# Research addendum: single-node start, expandable pool, Google Photos–like library

**Date:** 2026-12-04 · **Status:** research only, nothing implemented. This builds on [RESEARCH.md](RESEARCH.md) and **replaces its recommendation (§4) and roadmap (§7)** where they conflict. Evidence labels are the same: **[V]** verified official/project source, **[C]** community report, **[A]** my assumption or unverified knowledge, **[T]** must be tested on your phone.

**What changed:**
- Only **one 64 GB Android phone** is available for now.
- The system must grow to N nodes without a redesign.
- **Google Photos–like** features and a **Takeout migration** are now in scope.

**Priorities (from the user):**
1. Works with one phone.
2. Secure multi-user storage.
3. Automatic photo backup.
4. Google Photos migration.
5. Easy to add nodes.
6. Redundancy later.

**Unchanged:** $0 and no PC at runtime.

---

## 0. TL;DR

1. **Don't build a photo app. Use Ente.** Ente is open source and end-to-end encrypted. Its server (museum, written in Go) needs only **Postgres + any S3-compatible storage** [V]. Its clients generate thumbnails themselves, because the server can't see the photos. That makes the server light enough to plausibly run on a phone [A → T].
   - It already provides Android background backup with Wi-Fi/mobile-data control, folder selection and duplicate skipping [V].
   - It has a **Google Takeout importer** that reads Google's JSON sidecar files [V], and hidden albums behind biometric unlock [V].
   - Each user's data is encrypted on their own device, so **even you as admin can't see the other user's photos**.
2. **Immich doesn't fit, as verified, not assumed.** It needs 6 GB RAM (4 GB without ML) and 2+ cores, Postgres with the VectorChord extension, and officially Docker [V]. It stores files only on a local filesystem. Native S3 storage is still a feature request with no confirmed release [V/C]. So it can't sit on top of our storage layer without FUSE, which non-rooted Android doesn't offer [A]. A single-author Android port exists [C], but it isn't something to build on.
3. **The key architectural decision is that the storage layer speaks S3.** Ente, rclone, backup tools and our own future file UI all talk to one S3 endpoint.
   - **MVP:** that endpoint is an existing S3 server on the phone (**versitygw**, which stores objects as plain files [V]).
   - **Later:** you swap its storage backend for **our custom multi-node pool** (coordinator index + node agents). Nothing above the S3 line changes.
   - That's how "works with 1 node" and "add N nodes without redesign" fit together.
4. **One phone is one copy.** Losing, resetting or damaging the phone, or a storage bug, destroys everything that isn't elsewhere. Worse, with Ente **the Postgres database holds the file encryption keys: lose the database and the photo files can't be decrypted** [V].
   - **Keep Google Photos (or the Takeout archive) as the second copy** until there is a second node *and* a tested off-site backup.
   - Back up the database every night, off the phone.
5. **Capacity is the next real constraint.** 64 GB minus Android itself leaves roughly 35–45 GB for two users [A → measure]. Many Google Photos libraries are bigger than that. Before planning the migration we need the actual size of your library.

---

## 1. Revised architecture

```
 Clients ───────────────────────────────────────────────────────────────
  Ente Android app (auto-backup) · Ente web app · Ente desktop (one-time Takeout import)
  Files: web file UI (MVP: copyparty; later: custom UI over S3)
        │  all over Tailscale (WireGuard, NAT traversal, no open ports)
        ▼
 Storage phone #1 (Termux, MVP) ─────────────────────────────────────────
  museum (Ente API, Go) ── Postgres (Ente metadata + wrapped keys)
        │ S3 API (pre-signed URLs: clients upload/download DIRECTLY here)
        ▼
  ┌──────────── S3 gateway  ◄── THE STABLE SEAM ────────────┐
  │ MVP:   versitygw, POSIX backend → plain files on disk    │
  │ Later: versitygw + custom "pool" backend ─┐              │
  └───────────────────────────────────────────┼──────────────┘
  node agent: heartbeat (capacity, free space, battery temp, uptime), scrub
        │  outbound HTTPS                     │ chunk/object traffic between nodes (tailnet)
        ▼                                     ▼
 Cloudflare (free) ──────────────────     Storage phone #2..N (later)
  Worker API + D1: node registry,          node agent + local object store
  health, location index, alerts (Cron),
  status page, small off-site catalog backups
```

**Why this shape:**
- **Ente handles everything photo-related**: UI, mobile backup, timeline, albums, thumbnails, sharing, migration and encryption. That's priorities 2–4 with almost no custom code.
- **The S3 gateway is the boundary between "existing software" and "our project".**
  - Ente already hands clients **pre-signed URLs** for the storage endpoint, so photo bytes go **directly from the client to the phone** [V]. That's the "direct transfer" requirement, met by design.
  - Ente's docs say the endpoint must be reachable by clients, not just by the server [V]. Over Tailscale, that's the phone's tailnet address.
- **Cloudflare stays a coordinator, never in the data path.** In the MVP it holds the node registry, health, alerts and a small off-site catalog. Once a second node exists, it also holds the location index.

---

## 2. Expandable storage-node design (the custom open-source core)

These are the requirements you listed, and how each one is met. The design is ours; the building blocks are verified where marked.

| Requirement | Design |
|---|---|
| Works with 1 node | N=1 is just the general case. Placement always picks from "nodes that are online and have space"; with one node, that's always node 1. |
| No hardcoded node limit | Nodes are rows in `nodes`. Placement and repair loop over whatever is registered. |
| Nodes register and report capacity, health, connectivity | **Enrollment:** a one-time code from the admin page, plus a per-node Ed25519 key (as in RESEARCH.md §Q6). **Heartbeat:** every 60 s, reporting free/total bytes, battery temperature and charging state, uptime, scrub errors, agent version and tailnet address. Stored in D1, with history kept as daily aggregates to save writes. |
| Coordinator keeps a file-location index | D1 table `objects(bucket, key, size, checksum, created, state)` plus `replicas(object_id, node_id, state)`. One row per object and per replica. **Not** a hash ring: an explicit index allows "write to any available node" and later rebalancing. *Garage* uses hash placement instead. With few nodes, that makes writes fail when the node that owns a key is offline, and its replication factor can't be changed on a live cluster [V]. That's why it's rejected as the pool. |
| One unified space | Users only ever see S3 buckets through Ente or the file UI. Which node holds an object is invisible to them. |
| Offline node → unavailable, not deleted | Node state goes `online → suspect (missed heartbeats) → offline`. Its replicas are marked `unavailable`. Reads that need them return "temporarily unavailable" (S3 503). **Nothing is deleted or re-replicated automatically** until an admin marks the node `lost`, or a long timeout passes *and* redundancy exists to copy from. |
| Future redundancy and recovery | A per-bucket `target_replicas` setting, fixed at 1 today. When a second node arrives, raising it to 2 queues `repair` jobs. A node agent pulls missing objects from a peer over the tailnet, verifies the checksum, then reports. Returning nodes reconcile their inventory against the index. Scrubbing finds bit rot and, once a second copy exists, repairs from it. |

**The D1 write budget is real** [V]: 100k rows/day, and each indexed column adds at least one extra row written. Queries **fail** once the limit is reached.
- Ente stores roughly two objects per photo (the file and its thumbnail) [A].
- At about 3 rows written per object, D1 can index roughly **15–30k photos per day**. Enough for steady use; a big migration spreads over a few days.
- **Design rule:** the gateway node keeps a local journal (SQLite) and syncs to D1 in batches. An upload must **never** fail because Cloudflare is unreachable or the daily limit is hit; the index catches up later.

**How the pool plugs in:**
- versitygw is designed for pluggable backends: POSIX, Azure, and S3 proxy today, plus community "plugins" [V/C].
- Our pool becomes another backend. versitygw still handles S3 signatures, multipart uploads and the API surface. We handle placement, the index and node I/O.
- Because the MVP backend stores objects as plain files laid out by bucket/key [V], the pool backend can **adopt node 1's existing files in place**, with no migration copy.
- Fallback if versitygw doesn't run in Termux: Garage, single node [V: Ente's docs recommend it now that MinIO has dropped open-source support]. This costs a one-time copy later.

---

## 3. Google Photos–like features: existing vs. custom

| Feature | Provided by | Evidence / gap |
|---|---|---|
| Automatic Android background backup | **Ente app** | [V]. Needs battery optimization turned off for Ente [V]. OEM killers on *the users' phones* apply too [T]. |
| Wi-Fi only vs. mobile data | Ente | [V] (Wi-Fi only by default) |
| **Charging-only uploads** | ❌ not found in Ente | Immich has it [V]; Ente's docs don't mention it. Options: accept, contribute it upstream (AGPL project), or use Android's own battery controls. |
| Folder selection | Ente | [V] (per device folder) |
| Duplicate detection | Ente | [V] (skips re-uploads of the same file). How exactly it hashes is [A]. |
| Resumable uploads | Ente (multipart S3) | [A → T]: verify that a large video upload survives a network drop. |
| Timeline, albums, thumbnails | Ente | Core features [A: product docs, not checked line by line]. Thumbnails are made on the client [V via the E2E design]. |
| Video playback | Ente | Playback works [A]. Streaming for large videos (vs. download-then-play) is [A → T] on a phone server. |
| Faces / search | Ente (on-device ML) | [A]. Immich-style server-side ML is not possible on this hardware. |
| Multi-user, private spaces | Ente accounts, E2E | Stronger than authorization alone: the admin can't read other users' photos [V/A]. Per-user quotas through the self-hosted admin tooling [A]. |
| Hidden/private photos | Ente Hidden + App lock | [V]. Mobile only; hidden items stay visible in "On device" albums until removed from the phone's gallery [V]. |
| Web interface | Ente web app (static build, served from the phone over the tailnet) | [V: buildable static site]. **Whether it works over plain HTTP** (not a secure context) is [T]. That's the same secure-context issue as RESEARCH.md TL;DR #4. |
| Takeout import with metadata | **Ente desktop app** | [V]. Reads sidecar JSON, recreates albums from folders, dedups album copies. Mobile apps can't import Takeout [V]. |
| General (non-photo) files | MVP: **copyparty**, per-user volumes on the phone | Existing software, but stored outside the S3 pool and not E2E encrypted. Accepted temporary debt. Later: a custom file UI over S3 (custom). |
| Node registry, health, alerts, location index, placement, repair | **Custom** (Workers + D1 + node agent + versitygw backend) | The open-source core. |
| Keeping it alive on Android | Termux + Termux:Boot + wake lock + OEM settings (glue scripts); later a custom node app | See RESEARCH.md §Q1–Q2 |

**Immich, checked against the requirements:**
- RAM: 6 GB minimum, 4 GB without ML [V].
- Postgres 14–19 + VectorChord, which the server refuses to start without [V].
- Docker is the official install method [V].
- Local filesystem only; S3 not shipped [V/C].
- The Android/Termux port is unofficial, from a single author, and runs Postgres inside proot [C].

**Verdict:** not viable as the MVP photo layer on an old phone, and it can't use our storage pool. Revisit only if a real always-on server ever joins (e.g. a mini-PC), which conflicts with the $0 rule anyway.

---

## 4. Google Photos migration (Takeout)

**What Takeout gives you:**
- Your **originals**, and edited versions as separate "-edited" files [C].
- A **JSON sidecar** per item with the taken-time, location and description [V via Ente/immich-go docs].
- Albums as folders, with each photo copied into every album it belongs to. Unalbumed items go in "Photos from YYYY" folders [V].

**What it doesn't give you, or gives badly:**
- Shared albums owned by **other people**, partner sharing, and who an album is shared with [C].
- Comments and likes [A].
- Face/people labels [A].
- Items in trash.
- Possibly **Locked Folder** (see below).
- A photo and its JSON can end up in **different zip parts**, so matching fails unless all parts are merged first [V].
- Wrong dates when Exif disagrees with the JSON. **Re-importing doesn't fix dates on files Ente already accepted** [V], so the first import must be right.

**Procedure:**
1. Check your Google storage usage for Photos. That's the size of the problem.
2. Request a Takeout with Photos only. Use the largest zip size, to reduce split pairs.
3. Download and **merge all parts into one folder**. This needs roughly twice the library size in temporary disk space.
4. **Pilot:** import one album and verify dates, locations, live/motion photos and videos.
5. Full import with the **Ente desktop app**, then compare counts.
6. **Keep the Takeout archive and your Google Photos library** as the off-site second copy. Don't delete anything from Google until a second node and an off-site backup are proven by a restore test.

**PC note:** downloading, merging and importing realistically happens on a computer (the desktop importer, and the temporary space needed). This is a **one-time migration step**, not a runtime dependency. Please confirm that's acceptable; the alternative is the web uploader with an unzipped folder [V], which still needs a device with enough space.

### Locked Folder

- **Not confirmed either way.** Google's Locked Folder help says to **move items out before transferring them** [V: Google support], and a third-party guide says not to assume Takeout includes them [C]. I found no official statement that Takeout includes Locked Folder items. **[T]: test with one dummy item first.**
- **Privacy-preserving procedure** (design, test on a dummy item first):
  1. On the phone that has the Locked Folder, **turn off Google Photos backup** temporarily. Otherwise items moved out land in your main cloud library.
  2. Close or disable other apps that read the gallery (other cloud backups, messaging apps).
  3. Move the items out of Locked Folder.
  4. Immediately upload them with the Ente app into a dedicated album, then **hide** that album (biometric lock) [V], and turn on Ente App lock.
  5. Delete the local gallery copies *and* empty the device trash. Ente warns that hidden items still show in "On device" albums while they remain in the phone's gallery [V].
  6. Verify in Ente's Hidden section, then delete from Google's Locked Folder if you want.
- **What we can't control:** while the items are outside the Locked Folder (a few minutes), any app with media permission could see them. Keep that window short, on a quiet device.

---

## 5. Data-loss risks with one storage node (read this before trusting it)

With one node, **every file exists exactly once** in this system. These events cause permanent loss of anything not also stored elsewhere:

| Event | Effect |
|---|---|
| Phone lost, stolen, dropped, water-damaged, or the battery swells and fails | Total loss |
| Factory reset, Termux uninstalled/cleared, a careless `rm` | Total loss (Termux data lives in app-private storage unless moved; RESEARCH.md §Q1) |
| Flash wear or bit rot on an old phone | Silent corruption. Scrubbing can **detect** it but has **nothing to repair from**. |
| **Postgres corruption or loss** | **Every photo becomes undecryptable**, even if the files survive, because the database holds the file keys [V] |
| Loss of the museum secrets (`key.encryption`, `key.hash`, `jwt.secret`) | The backups can't be restored to a working instance [V] |
| A user forgets their password **and** recovery key | That user's photos are gone. This is the price of E2E encryption; nobody can recover them, including you. |
| Bugs in our own code later | The pool phase must not touch real data until restore drills pass |
| Mistaken deletes | Ente's trash helps for 30 days [A]; nothing beyond that |

**Mitigations, in order:**
1. **Google Photos / the Takeout archive stays the second copy** during the single-node era. This is the main safety net, and it's free.
2. **A nightly database backup off the phone.** Postgres dump plus Ente config. The dump is small, and the sensitive file keys in it are wrapped by each user's master key [V/A], so storing it with a free provider is acceptable. Candidates: Cloudflare KV/R2 or a free cloud drive via rclone [A → verify quotas and whether a card is required]. **Keep the museum secrets in a password manager, separately.**
3. Monthly **restore drill**: rebuild Ente from the backups on another device (e.g. the PC, as a test only) and open a photo.
4. Every user writes down their **Ente recovery key** on day one.
5. Hardware care: charge limiting, ventilation, monthly inspection (RESEARCH.md §Q1).
6. When phone #2 arrives: set `target_replicas=2` for photos and let repair copy everything. Only after that **and** a tested off-site copy should Google Photos stop being the backup.

---

## 6. What needs custom development vs. what exists

**Existing software (configure and integrate):**
- **Ente:** museum, web, Android and desktop apps.
- **Postgres** in Termux. `pkg install postgresql` works; keeping it alive is the hard part [C].
- **versitygw** (S3 gateway) or **Garage** as fallback.
- **Tailscale.**
- **copyparty** (general files, MVP).
- **rclone** (backups and exports).
- **Termux, Termux:Boot.**

**Integration work (scripts and config, still real effort):**
- Building museum and versitygw for Termux on arm64 (native, or proot if cgo/glibc issues appear) [T].
- Process supervision and restart scripts.
- Postgres tuning for low RAM.
- The nightly backup job.
- The Ente web build pointed at the phone.
- Locked Folder and Takeout runbooks.

**Custom development (our open-source project):**
1. **Coordinator** (Worker + D1): node enrollment and keys, heartbeat/health, node state machine, alerts (Cron), admin status page. *(Small; useful from day one even with one node.)*
2. **Node agent:** heartbeats, capacity and battery telemetry, scrubbing, later inventory reconciliation and peer-to-peer repair transfers.
3. **versitygw "pool" backend:** placement, the location index (local journal + D1 sync), unavailable/503 semantics, multi-node reads and writes.
4. **Replication and repair engine:** target replicas per bucket, repair queue, rebalancing on node add or remove.
5. **General file UI over S3**, per-user, possibly with client-side encryption (later).
6. **Android node app:** a `specialUse` foreground service and setup wizard (later; RESEARCH.md §Q1).
7. **WebRTC/browser-without-VPN transport** (much later; RESEARCH.md §Q4–5).

---

## 7. Revised phased roadmap (replaces RESEARCH.md §7)

| Phase | Goal | Custom code | Exit criteria |
|---|---|---|---|
| **0. Prove the phone** | Model/Android/RAM/free space; Termux + Tailscale; keep-alive fixes; 7-day uptime log | none | Uptime %, throughput, RAM headroom known |
| **1. Photo MVP (1 node)** | Postgres + versitygw + museum in Termux; Ente apps for both users; nightly off-phone DB backup | glue scripts | Both users auto-backing up; **restore drill passes** |
| **2. Migration** | Takeout pilot album → full import; Locked Folder procedure | none | Counts match; dates/albums spot-checked; Google copy kept |
| **3. Coordinator v1** | Node enrollment, heartbeat, health dashboard, offline alerts; copyparty for general files | small | Phone shows online/offline correctly through reboots; alerts arrive |
| **4. Pool backend (still 1 node)** | versitygw pool backend + location index; adopt existing objects in place | core | Ente works unchanged on the new backend; chaos tests pass |
| **5. Node #2** | Enroll, placement by free space, unavailable semantics, then replicas=2 + repair | core | Kill/wipe-a-node drills: zero loss |
| **6. Product** | Android node app, general file UI, WebRTC transport, docs → open source | large | Someone else installs it from the docs |

---

## 8. Questions that decide the next step

1. **The phone:** model, Android version, **RAM**, and free storage after a reset. RAM decides whether Postgres + museum + gateway fit.
2. **Library size:** how many GB of Google Photos you and the second user have (Google account → Storage → Photos). This decides whether 64 GB is enough.
3. Is the **one-time use of the PC for the Takeout import** acceptable?

---

## 9. Sources

**Immich**
- Requirements: https://docs.immich.app/install/requirements
- Mobile backup docs: https://docs.immich.app/features/mobile-backup
- S3 discussion #19979: https://github.com/immich-app/immich/discussions/19979
- Native deployment discussion #1657: https://github.com/immich-app/immich/discussions/1657
- Android/Termux port write-up: https://dev.to/gennyi07/immich-on-androidtermux-without-docker-root-or-glibc-aarch64-port-301i
- immich-go: https://github.com/simulot/immich-go

**Ente**
- External S3 guide: https://help.ente.io/self-hosting/guides/external-s3
- Kubernetes Helm guide (Garage recommended, MinIO not): https://ente.io/help/self-hosting/guides/photos-k8s-helm
- Connecting to a custom server: https://help.ente.io/self-hosting/guides/custom-server
- Self-hosted web app: https://help.ente.io/self-hosting/guides/web-app
- Manual setup (without Docker): https://ente.io/help/self-hosting/installation/manual
- Backing up an instance: https://help.ente.io/self-hosting/administration/backup
- Import from Google Photos: https://help.ente.io/photos/migration/from-google-photos
- Metadata FAQ: https://help.ente.io/photos/faq/metadata
- Backup and sync: https://help.ente.io/photos/features/backup-and-sync
- Backup and sync FAQ: https://help.ente.io/photos/faq/backup-and-sync
- Hiding photos and albums: https://help.ente.io/photos/features/albums-and-organization/hide
- App lock: https://ente.com/help/photos/features/account/app-lock

**Google**
- Google Photos Locked Folder help: https://support.google.com/photos/answer/9666875
- Google Takeout help: https://support.google.com/accounts/answer/3024190
- Takeout missing files (third-party): https://metadatafixer.com/learn/google-takeout-missing-files

**Storage software**
- versitygw: https://github.com/versity/versitygw
- versitygw POSIX transparent namespace: https://github.com/versity/versitygw/wiki/POSIX-Transparent-Namespace
- versitygw plugins article: https://dev.to/ben_mcclelland/versitygw-plugins-how-to-enable-s3-access-for-any-storage-system-333n
- Garage layout operations: https://garagehq.deuxfleurs.fr/documentation/operations/layout/
- Garage issue #776 (changing replication factor): https://git.deuxfleurs.fr/Deuxfleurs/garage/issues/776
- rclone serve s3: https://rclone.org/commands/rclone_serve_s3

**Cloudflare**
- D1 pricing (index writes): https://developers.cloudflare.com/d1/platform/pricing/

**Termux**
- PostgreSQL on Termux (gist): https://gist.github.com/soiqualang/e20b627e83a64114727888143e8d255c
