# Design: the drawercloud storage pool (two phones, one storage)

**Date:** 2026-12-07 · **Status:** approved by the owner 2026-12-08 · plan: [2026-12-08-storage-pool-plan.md](2026-12-08-storage-pool-plan.md) · **Phase:** RESEARCH-2 §7 phases 4–5 (pool backend, node #2)

## 1. Intent

Make the itel A50 and the realme C11 act as **one S3 storage** behind Ente. Ente's server (museum) and the Ente apps keep using the single storage address they use today, and never learn which phone holds a file.

**Why:**
- **Space.** The itel has ~27 GB safely usable for photos, and two users' libraries will outgrow it. The realme has ~16 GB free that is currently wasted. microSD cards will grow each phone later.
- **Learning.** The owner wants to learn by building this in Go, a new language for them. They know Node.js, C, C++ and some Python.
- **Open source.** The pool is the core of drawercloud: "turn the phones in your drawer into one cloud". It must work for N phones, not just these two.

## 2. Goals, non-goals, anti-goals

**Goals**
1. Ente works **unchanged**: same endpoint, same bucket (`b2-eu-cen`), same credentials, same pre-signed URLs.
2. New objects are placed across phones by free space (§5.3). Two phones today, N later, with no hardcoded node count.
3. The ~5,000 objects already on the itel are **adopted in place**, with no copy.
4. A phone being offline makes its objects **temporarily unavailable** and never deletes or loses anything. Uploads keep working as long as any phone has room.
5. The index (which phone holds what) can be **rebuilt from the phones alone** if it is ever lost.
6. The owner learns Go by writing the pool's core (see §9).

**Non-goals (this phase)**
- More than one copy of an object (replication, `target_replicas > 1`). The schema leaves room for it; no code uses it.
- Moving existing objects between phones (rebalancing).
- The Cloudflare coordinator / D1. *Scope change:* RESEARCH-2 put "Coordinator v1" (phase 3) before the pool. It moves after the pool because health alerts already exist (D11) and the pool doesn't need it for correctness (§5.6).
- microSD cards, the Android node app, a general file UI, WebRTC.

**Anti-goals (a failure even if it technically works)**
- Any real photo lost or made unreadable by pool code. The cutover happens only after the test plan in §8 passes, including a rollback rehearsal.
- An upload reported as successful before the bytes are durable on a phone. The pool keeps the `--fsync` guarantee.
- The realme's ColorOS flakiness making **uploads** fail, or making the **timeline** blank. Offline means "that full-size photo can't open right now", nothing worse.
- Storage or admin services reachable from outside the tailnet. The realme's store must not listen on the home LAN.
- Secrets in the repo. Node credentials live in `~/.config/personal-cloud/` like the others.

## 3. Constraints

- Stock Android plus Termux, **no root** (so no FUSE or network filesystems), $0, Tailscale for every connection (D1, D7).
- itel: arm64, ~4 GB RAM, runs Postgres + museum + versitygw. realme: arm64, ~1.8 GB RAM (~900 MB available), runs only sshd/heartbeat/crond today. The realme also receives the nightly DB backups (D8); those stay where they are.
- Android SELinux forbids `O_TMPFILE` linking, so versitygw runs with `--disableotmp`.
- versitygw **v1.11.0** (commit date 2026-11-06), Go 1.27.4 on the itel. The backend interface (`backend/backend.go`) has 58 methods.
- museum uses these S3 calls on the bucket: `HeadObject`, `GetObject` (+ pre-signed), pre-signed `PutObject`, `CreateMultipartUpload`, pre-signed `UploadPart`, `ListParts`, `ListObjectsV2`, `CopyObject`, `AbortMultipartUpload`, `DeleteObject`. Clients finish multipart uploads directly through a pre-signed URL. Object keys look like `<userID>/<uuid>`; files and thumbnails can't be told apart by name.
- The repo is public: docs use placeholders (`<itel-tailnet-ip>` etc.).
- Destructive steps need the owner's explicit approval (CLAUDE.md).

## 4. Approaches considered

| Approach | Trade-off | Verdict |
|---|---|---|
| **A. A pool backend built into a fork of versitygw** | versitygw keeps doing S3 (signatures, pre-signed URLs, multipart protocol, CORS). We write placement, the index and routing. Cost: we carry a fork and re-apply it when versitygw updates (we already patch museum this way). | **Chosen** by the owner. The learning goes into the pool itself. It's where RESEARCH-2 planned the pool to plug in. |
| B. Our own S3 router in front of plain versitygw on each phone | No fork, but the router must verify SigV4 / pre-signed URLs and re-sign every request. Much more security-sensitive code that isn't drawercloud's interesting part. | Rejected. |
| rclone `union` + `rclone serve s3` | No custom code; unknown whether Ente's pre-signed and multipart uploads work through it. | Rejected: the owner wants to build the pool. |
| Garage (multi-node S3) | With few nodes, writes fail when a key's owner node is offline, and the replication factor can't change on a live cluster (RESEARCH-2 §2). | Rejected. |
| Ente-level split (different users on different buckets) | museum has one primary bucket; extra buckets are full replicas, not extra space. | Not possible. |

## 5. The design

### 5.1 Shape

```
 Ente apps ──pre-signed S3 URLs──► itel :3200  versitygw (fork) ── backend: POOL
                                                   │
                     ┌─────────────────────────────┼──────────────────────────────┐
                     │ pool backend                                                │
                     │  • index: SQLite on the itel (object → node)                │
                     │  • placement (§5.3) · offline handling (§5.5)               │
                     │  • node "itel":   embedded posix backend → ~/cloud/s3        │
                     │  • node "realme": S3 client (versitygw's s3proxy) ─────────┼──► realme :3200
                     └─────────────────────────────────────────────────────────────┘     plain versitygw (posix,
  museum ── same endpoint, same bucket, same keys as today                                --fsync --disableotmp)
                                                                                          + node agent :3290
```

- **Data path:** every byte goes through the itel, which forwards objects bound for the realme over the tailnet. Clients never talk to the realme. This keeps museum and the apps unchanged.
- **Nodes are configuration.** A config file on the itel lists nodes (name, kind `local`/`s3`, endpoint, credentials file, reserve). Adding a third phone = add an entry. No code change.

### 5.2 The index

SQLite on the itel (`~/cloud/pool/index.db`), WAL mode, `synchronous=FULL`.

```
nodes(node_id, name, kind, endpoint, state, reserve_bytes, last_seen)
objects(bucket, key, node_id, size, etag, created, state)   -- PRIMARY KEY (bucket, key)
uploads(upload_id, bucket, key, node_id, created)           -- multipart uploads in progress
pending_deletes(bucket, key, node_id, requested)            -- deletes waiting for an offline node
```

- `objects` has **one row per object**; a `replicas` table is deferred until replication. `state`: `present`, `writing`.
- The index is a **cache of what the phones hold, not the source of truth.** Objects on every node keep versitygw's plain-file layout (`<root>/<bucket>/<key>`), so `pool rebuild-index` can re-create it by listing each node. That's why losing the itel's index is recoverable, and why no off-site index (D1) is needed yet.
- The nightly backup (D8) adds a consistent copy of `index.db` (SQLite `.backup`), so a restore doesn't have to wait for a full rescan.

### 5.3 Placement (owner's choice: option 2)

Decided at `PutObject` and at `CreateMultipartUpload`. Let `usable(n) = free(n) − reserve(n)`.
1. **Small objects stay on the gateway node (the itel).** If the size is known and **< 1 MiB** (thumbnails, small files), choose the itel, as long as `usable(itel) ≥ size`. With every thumbnail on the itel, the timeline survives the realme being offline.
   - *Claude's call:* if the itel is at its reserve, small objects **fall through to rule 2** rather than eat into the reserve or fail the upload. Protecting Postgres (D9) and keeping uploads working (goal 4) both rank above the "thumbnails on the itel" preference. The pool raises an alert ("gateway at reserve") when this happens.
2. Otherwise choose **randomly, weighted by `usable`**, among **online** nodes with `usable ≥ size` (≥ 1 GiB for multipart, where the final size is unknown). Today (itel ~27 GiB usable, realme ~14 GiB) that sends roughly a third of new photos to the realme from day one, which is the behaviour the owner chose. It is **not** "most free space wins": that would put nothing on the realme until the itel had shrunk to the realme's level, months away.
3. **Reserves:** itel 5 GiB (Postgres, logs, the 5 GB disk alert), realme 2 GiB (backups, Android). Configurable per node. The "~27 GB" in §1 is today's `statfs` free (32 GB) minus the itel's reserve.
4. No node qualifies → versitygw's "insufficient storage" error. Ente marks the upload failed and retries later.
5. A node that fails mid-write → the pool retries once on another qualifying node **only if the body can be replayed** (small objects, buffered); larger single-part bodies fail and Ente retries the upload.
6. **Rollback-window cap:** see §5.6.

Multipart: all parts of one upload go to the node chosen at `CreateMultipartUpload` (recorded in `uploads`); the remote node runs the multipart protocol natively. If that node goes offline mid-upload, the upload fails and Ente restarts it.

### 5.4 Operations

| S3 operation | Pool behaviour |
|---|---|
| `PutObject` | Place (§5.3); write `objects` row as `writing`; stream to node; on success → `present`. |
| `GetObject`, `HeadObject` | Look up the index → that node. Not in the index → check the local posix store (adoption safety net) → `NoSuchKey`. Node offline → `503 ServiceUnavailable`. |
| `CreateMultipartUpload` / `UploadPart` / `ListParts` / `CompleteMultipartUpload` / `AbortMultipartUpload` | Route by `uploads`; on complete, add the `objects` row. |
| `DeleteObject` | Delete on the node and remove the row. Node offline → record in `pending_deletes`, remove from `objects`, return success; applied when the node returns. (museum's deletes come from its 45-day queue and must not stall on a flaky node.) |
| `CopyObject` | Same node → native copy. Different node → stream across. |
| `ListObjectsV2` | Answered **from the index**, so listings don't change when a phone is offline. |
| Bucket-level calls (create, head, CORS, ACL, policy, versioning…) | Delegated to the itel's posix backend, as today. The realme's bucket and credentials are created once at node setup. |
| Everything else of the 58 methods | Pass straight through to the itel's posix backend, or return "not implemented" if it can't be correct in a pool. |

### 5.5 Node health

- A node is `online`, `suspect` (1–2 failed requests or probes) or `offline` (≥ 3, or no probe success for 2 min). Probes every 30 s.
- **Node agent** on the realme (`:3290`, tailnet + 127.0.0.1 only, shared-secret header): `GET /status` → free/total bytes of the store, uptime, battery temperature, charging. It's tiny now and becomes RESEARCH-2's node agent later (heartbeats, scrub, repair). The itel's own free space comes from `statfs`.
- On return to `online`: apply `pending_deletes` for that node.
- `node-health.sh` alerts (D11) gain: "pool node offline > 15 min", "pool index unreadable".

### 5.6 Adoption, cutover and rollback

- **Adoption:** on first start, the pool scans the itel's existing store and inserts every object as `present` on node `itel` (~5,000 rows today). No file moves.
- **Cutover** (real data, needs the owner's approval): nightly backup → stop museum + versitygw → install the fork with the pool config → start → verify (ping, a test upload from each user, a full-size open of old and new photos).
- **Rollback:** the itel's files are untouched by adoption, so the stock binary can be reinstalled. Objects already placed on the realme must first be **copied back** to the itel by a `pool drain <node>` command, written and tested before cutover. `drain` checks first that everything fits on the target node (above its reserve) and refuses otherwise.
- **Rollback window (owner's decision): a 4-week trial.** For 4 weeks after cutover the pool enforces a **cap**: total stored bytes across all nodes may not exceed what the itel alone can hold above its reserve, so `drain realme` always remains possible. Uploads beyond the cap get "insufficient storage" (Ente retries later). After 4 weeks without a serious problem, the owner lifts the cap (a config flag, `rollback_cap: false`) and the pool becomes permanent; from then on, recovery from a pool bug means fixing it in place. The cutover date, the cap's end date and how to lift it go in RUNBOOK.md.

### 5.7 Where things run and how they start

- realme: versitygw (posix, `--fsync --disableotmp`, `<realme-tailnet-ip>:3200` + `127.0.0.1:3200`, its own root credentials), node agent, both supervised by a `run-node.sh` started from `start-node.sh`. Termux stays locked in Recents.
- itel: the fork replaces `~/bin/versitygw`; `run-ente.sh` passes `pool --config ~/.config/personal-cloud/pool.yaml` instead of `posix …`.
- Builds: the fork lives in our own repository (a `pool/` package + a small patch registering the `pool` subcommand), built with `GOOS=android GOARCH=arm64` on the PC or natively in Termux.

## 6. Development setup

- Code is written in **VS Code on the Windows PC**. The pool's logic (placement, index, state machine) is written against small Go interfaces so it runs and is unit-tested on Windows with fake nodes (`go test`).
- Integration tests run on a **separate test instance**: a second pool versitygw on the itel (port `3300`, its own bucket and data dir) + the realme's store under a test bucket. **Dummy files only.** Real photos are untouched until cutover.

## 7. Docs

- DECISIONS.md: new decisions for "pool approach A", "placement option 2", "coordinator after pool", "learning split" (and P1 confirmed).
- ARCHITECTURE.md (doesn't exist yet): written as part of this phase from §5.
- RUNBOOK.md: node offline, rebuild index, drain a node. BACKUP.md: the index copy.

## 8. Test plan and exit criteria

1. **Unit tests** (Windows): placement rules, reserves, offline fallback, state machine, pending deletes, index rebuild from fake node listings.
2. **Integration** (test instance, dummy files):
   - S3 conformance for the operations in §5.4 using `aws`-style signed requests and pre-signed URLs, single-part and multipart (≥ 100 MB).
   - **A test museum, end to end** (*Claude's call*). A second museum process on the itel, `:8081`, tailnet-only, with its **own database inside the existing Postgres** (no second Postgres server), pointed at the test pool (`:3300`). It runs only during test sessions, after museum's connection pool is capped (PROGRESS.md open issue). Real Ente apps (the desktop app, including its CORS preflight, and one phone) sign in to a **test account** on it and upload/view/delete dummy photos. Why: the first time real Ente apps hit the pool must not be the production cutover; the desktop CORS failure showed scripts miss things.
3. **Chaos drills:** kill the realme's Termux mid-upload; reboot each phone; unplug Wi-Fi on the realme for an hour; fill a node to its reserve. Expected: no lost or half-visible object, uploads land on the other node, everything readable after recovery.
4. **Index drills:** delete `index.db` on the test instance → `pool rebuild-index` → identical listing.
5. **Rollback rehearsal:** `pool drain realme` on the test instance → stock versitygw reads everything.
6. **Cutover gate:** 1–5 pass, the 7-day uptime test has passed, and a fresh backup + restore drill passed. Then the owner approves the cutover.

## 9. Learning plan and the split of work (owner's choice)

- **Warm-up (≈3–4 sessions):** *A Tour of Go*; then two small exercises: (1) read/write files the way versitygw lays out objects; (2) a toy two-folder pool with placement + `go test`. Key concepts: interfaces, errors as values, `context`, goroutines, modules, table-driven tests.
- **The owner writes:** placement, the index (schema, queries, rebuild), node state machine and offline behaviour, pending deletes, adoption scan, `drain`.
- **Claude writes, with explanations:** the pass-through methods, the versitygw subcommand/config wiring, the S3 client glue to the realme, the node agent's HTTP plumbing, build scripts and Termux service scripts.
- Each piece: Claude explains the idea → the owner writes it → tests → Claude reviews. Per CLAUDE.md, after two failed attempts Claude steps in and explains.
- Estimated 4–6 weeks part-time.

## 10. Left to the builder

- Exactly which of the 58 backend methods need pool logic vs. pass-through (beyond §5.4), and how versitygw's `s3proxy` code is reused as the remote-node client.
- Config file format details, SQLite driver choice (pure-Go preferred, so it builds for android/arm64 without cgo), log format.
- Exact probe timings and the error code returned when no node has space.
- Reconciling objects left in `writing` after a crash, and duplicates found during `rebuild-index`.
- Writing the pool for "the gateway node" in general rather than "the itel" by name.
- Keeping versitygw's Apache-2.0 notices in the fork alongside drawercloud's MIT licence.
