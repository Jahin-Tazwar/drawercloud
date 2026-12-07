# Research: Free personal cloud with Android phones as storage nodes

**Date:** 2026-12-02 · **Status:** research only. No implementation decisions are final until recorded in `DECISIONS.md`.

**Evidence labels used throughout:**
- **[V]** Verified this session against official docs or a project's own repo/site (links in §10).
- **[C]** Community-reported (forums, blogs, third-party guides). Probably true, but not official.
- **[A]** My assumption or prior knowledge, **not** verified this session. Treat it as a hypothesis.
- **[T]** Must be tested on *your* phones. No document can answer it.

---

## 0. TL;DR

1. **This is feasible, but it is a real software project, not a configuration exercise.** No existing open-source tool turns two Android phones into a reliable, multi-user, web-accessible storage pool coordinated from Cloudflare. You will write a coordinator and a node daemon. Existing tools cover pieces: resumable uploads, WebRTC, replication ideas, and a single-phone file server.
2. **The phones are the biggest risk, not the cloud side.** Android background killing (especially on Xiaomi/MIUI), battery health on a phone plugged in 24/7, and flash wear decide whether this works. Phase 0 must test the phones before any architecture work.
3. **Cloudflare's free tier fits the coordinator comfortably** for two users, *as long as file bytes never pass through it*. The limits are 100k requests/day, 10 ms CPU per request, D1 at 5M reads and 100k writes/day, and 5 GB. Since 2026-09-01, D1 queries **fail** when you exceed the free limits [V], so the schema must be write-frugal.
4. **Getting "direct client-to-phone" working from a browser is the hardest networking problem.** A page served over HTTPS cannot fetch from `http://<phone-ip>` (mixed content). A page served from the phone over plain HTTP is not a *secure context*, so in-browser encryption (WebCrypto), passkeys and PWA install don't work there [A, well-established browser behaviour]. The browser-native way to reach a phone directly is **WebRTC**, which needs a TURN fallback for some networks.
5. **With two phones, safety costs half your capacity.** To survive losing a phone, every important file needs a copy on both phones, so usable space ≈ the smaller phone's free space. Pooling (one copy each) gives you the sum of both phones, but a dead phone destroys its files. Both phones also sit in the same building, so **important data still needs a third, off-site copy**. Free options exist but are small.
6. **Recommendation:** a Cloudflare coordinator (Workers + D1 + one Durable Object) plus a node daemon on each phone with a **transport-agnostic chunk protocol**. Ship first over **Tailscale** (simplest, robust NAT traversal; native clients and WebDAV), then add **WebRTC** so any browser works without a VPN. Phase 0 starts with off-the-shelf tools on the phones to get something usable immediately and to measure reliability.

---

## 1. Constraints, and what they force

| Requirement | Consequence |
|---|---|
| Phones are the storage; no PC after development; free | Every always-on piece must run on the phones or on a free cloud tier. The cloud tier may hold **metadata only**. |
| Direct client↔phone transfers | File bytes must not flow through Workers. Workers only issue *permissions* and *directions*. |
| Phones behind NAT/CGNAT, no port forwarding | Phones must make **outbound** connections (to the coordinator, to a VPN mesh, or to WebRTC signaling) and be reached through hole-punching or a relay. |
| Survive outages and disconnections without corruption | Immutable, content-addressed chunks; atomic metadata commits; verify-before-ack; resumable uploads. |
| Two users, private spaces | Authorization at the coordinator plus scoped, short-lived tokens that phones can verify. Optionally end-to-end encryption, so neither phones nor the coordinator can read file contents. |
| Web + mobile access | The browser constraints in TL;DR #4 shape the whole network design. |

---

## 2. Findings by research question

### Q1. Can Android phones reliably act as storage nodes?

**Yes, with caveats. Reliability is earned per device, not guaranteed.**

**Option 1: Termux** (a Linux userland app)
- Runs real Linux binaries: Go/Rust static binaries, Python, etc. Good for prototyping and learning. [V/C]
- **Distribution caveat:** upstream recommends the **F-Droid or GitHub** builds. The Google Play build is maintained separately and is missing some fixes. [V: termux-app repo & discussion #4000]
- **Android 12+ "phantom process killer"** kills an app's child processes beyond 32, or when they use heavy CPU. It hits Termux hard. Fix: `adb shell settings put global settings_enable_monitor_phantom_procs false` (12L/13), or Developer Options → "Disable child process restrictions" (14+). [C, consistent across many sources and agnostic-apollo's docs]
- A Termux wake lock alone does not stop the phantom process killer. [C]
- Autostart after reboot: the Termux:Boot add-on. [A: its interaction with vendor killers is **[T]**]
- **Data-location trap:** Termux `$HOME` lives in app-private storage. **Uninstalling Termux or clearing its data deletes everything there.** [A, standard Android behaviour] Put stored data in shared storage (`termux-setup-storage`) or plan for it.

**Option 2: A custom Android app** (Kotlin, possibly embedding a Go core)
- Can run a **foreground service** with a persistent notification. That's the supported way to do long-running work.
- Android 14+: every foreground service must declare a type. [V] Android 15: `dataSync` and `mediaProcessing` services get **6 hours per 24 hours**, then are stopped. [V] **So a storage node must not use `dataSync`.**
- The `specialUse` type (permission `FOREGROUND_SERVICE_SPECIAL_USE`, subtype property `PROPERTY_SPECIAL_USE_FGS_SUBTYPE`) exists for use cases that fit no other type. [V: exists] **I believe it has no Android 15 timeout [A].** Google Play would demand a justification, but that doesn't matter for a sideloaded app. [A]
- `android:hasFragileUserData="true"` lets the user keep app data on uninstall (Android 10+). [A] "All files access" (`MANAGE_EXTERNAL_STORAGE`) is fine for sideloaded apps and lets data live outside the app sandbox. [A]
- More work up front, but it's the only route to a product other people can install. Termux is not something you can ask open-source users to configure.

**Hardware realities** [A, general engineering knowledge]
- **Batteries:** an old phone on the charger 24/7 is a battery-swelling and fire risk. Use a charge limiter if the phone has one (many Samsungs do). Otherwise use a timer smart plug, keep it on a non-flammable ventilated surface, and inspect it monthly.
- **Flash wear and bit rot:** old eMMC/UFS storage degrades. Periodic re-hashing (scrubbing) is required, not optional.
- **Capacity:** check each phone's real free space. Old phones often have 32–128 GB.

### Q2. Keeping services alive despite background restrictions

The layers that can kill your node, from most to least predictable:

1. **Android itself:** Doze, app standby buckets, foreground-service rules. Handle with a foreground service (`specialUse`), a battery-optimization exemption (`REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` is acceptable for sideloaded apps [A]), and a partial wake lock only while transferring.
2. **Phantom process killer** (Termux-style multi-process apps only, Android 12+). See Q1.
3. **Vendor killers.** **Xiaomi/MIUI/HyperOS sits in the most restrictive group** on dontkillmyapp.com. [C] The usual fixes: Autostart ON, Battery saver → "No restrictions", lock the app in Recents, and turn off "Pause app activity if unused". [C] **Your POCO X2 is a Xiaomi/MIUI device**, so expect this to be the main fight. [T]
4. **Reboots and updates:** start on boot (a `BOOT_COMPLETED` receiver for a custom app, or Termux:Boot). Note that Android 15 forbids starting some service types from `BOOT_COMPLETED`. `dataSync` is on that list; I believe `specialUse` is not [A → verify].

**Design principle:** assume the node *will* be killed. Correctness must never depend on uptime. Every write is crash-safe (temp file → fsync → atomic rename), and every reconnect re-announces state. Uptime only affects *availability*.

### Q3. Can Cloudflare Workers + D1 run the coordinator for free?

**Yes, comfortably, if file bytes never touch Workers.**

| Free-tier limit | Value | Relevance |
|---|---|---|
| Workers requests | 100,000/day [V] | Two users doing metadata calls plus two phones heartbeating every 60 s ≈ low thousands per day. Fine. |
| Workers CPU | **10 ms per request** [V]; waiting on I/O doesn't count [V] | Enough for JSON + SQL + signature checks. **Password hashing (PBKDF2/Argon2) may exceed it [A → T].** Prefer passkeys/OTP or Cloudflare Access for login. |
| Request body | 100 MB (account plan) [V] | Irrelevant if bytes go direct, and a reason they must. |
| D1 reads/writes | 5M rows read/day, **100k rows written/day** [V] | Writes are the scarce resource. Store each file version's chunk list as **one JSON row**, not one row per chunk. |
| D1 storage | 5 GB total [V] | Metadata for millions of files. Fine. |
| D1 enforcement | **Since 2026-09-01, queries fail when you exceed the daily limits** [V] | Must budget writes and degrade gracefully. |
| Durable Objects (SQLite-backed) | Available on the free plan; 100k requests/day; 5 GB [V] | One object for **node presence + WebRTC signaling** over hibernating WebSockets. Incoming WS messages count as requests at 20:1 [V]. |
| Cloudflare Access (Zero Trust) | Free up to **50 users** [V] | Optional ready-made login for the two human users. Whether it can protect a `workers.dev` hostname without a custom domain is **[A → verify]**. |

Other free features I expect to use but did not verify this session: Cron Triggers (periodic health and repair checks) and D1 Time Travel (point-in-time restore of metadata). [A]

**Terms-of-service note** [V]: Cloudflare's CDN terms disallow using the free CDN to serve "video and other large files" hosted *outside* Cloudflare. That's a strong reason **not** to proxy phone-hosted files through Cloudflare (see Architecture C).

### Q4 & Q5. Reaching phones behind NAT; direct transfers without public IPs

There are three realistic mechanisms:

**a) Mesh VPN (Tailscale).** Every phone and client runs Tailscale. WireGuard traffic is end-to-end encrypted and goes direct via NAT traversal, falling back to Tailscale's DERP relays when hole-punching fails. [A: well-documented Tailscale behaviour]
- The free Personal plan has **unlimited user devices** [V]. The user limit is reportedly 6 [C → verify on pricing page]. Non-commercial use only [V].
- Services running in Termux on a phone with the Tailscale app are reachable from other tailnet devices (commonly done with SSH on port 8022) [C → T].
- **Limitations:** every client device must install Tailscale. Android allows only one VPN at a time. Open-source users would depend on Tailscale's coordination service (or self-host Headscale, which needs a server).
- **Browser problem:** the phone serves plain HTTP on a `100.x` address, so a page from there is not a secure context. No WebCrypto, passkeys or PWA. HTTPS on the phone would need a real certificate, which in practice means a domain (paid; see §8).

**b) WebRTC data channels.** The browser and the phone exchange connection offers through the coordinator (signaling through a Durable Object). They then connect **directly** using STUN, encrypted with DTLS.
- It's built into every browser, runs from an HTTPS page with no mixed-content problem, and needs no VPN install. That makes it the best fit for "web access" and for an open-source product.
- **Fails on symmetric NAT/CGNAT pairs.** Mobile carriers are a common cause. Vendor estimates say **~10–20% of sessions need a TURN relay** [C]. Without TURN, those users can't connect.
- **Cloudflare TURN:** 1,000 GB/month free (shared with SFU), then $0.05/GB [V]. Whether it needs a payment method on file is **[A → verify]**. If it does, that's a soft paid dependency. A relayed transfer isn't "direct", but it doesn't pass through *your* coordinator, and the data stays encrypted end to end.
- **Phone side:** Pion (Go) supports Android [V]. Desktop benchmarks reach hundreds of Mbps [C]. Real phone throughput is unknown, and anecdotes run as low as a few MB/s [C → T]. Browsers have reported trouble above about 4 GB on a single channel [C], so chunk transfers.

**c) Reverse tunnel through a provider's edge (Cloudflare Tunnel).** The phone runs `cloudflared` and dials out, and Cloudflare proxies HTTPS to it.
- Simple, and works from any browser.
- **Not direct.** Every byte crosses Cloudflare's edge.
- **Large and video files from a non-Cloudflare origin conflict with the CDN terms** [V]. Named tunnels need a domain on Cloudflare (paid) [A]. The 100 MB per-request limit applies [V].
- `cloudflared` on Termux works with workarounds (DNS `resolv.conf` issue) [C].

### Q6. User isolation, authentication, permissions, node security

Here is the proposed model. It's a design, assembled from standard practice.

- **Humans → coordinator:** start with Cloudflare Access (email one-time code) or passkeys (WebAuthn: cheap to verify, no password hashing on 10 ms CPU). The coordinator issues a short-lived session.
- **Nodes → coordinator:**
  - Each phone generates an **Ed25519 device key** at first start.
  - You enroll it with a one-time code shown in your admin UI.
  - The coordinator stores only the public key.
  - Every node request and WebSocket is signed.
  - Revoking a node means deleting its key row.
- **Clients → nodes (the core idea):** the coordinator issues **capability tokens**, which are signed, short-lived and scoped. An example: "user U may PUT chunk H to node N until T". Phones verify the signature with the coordinator's **public key**, so a phone can authorize transfers **without calling the coordinator** for each chunk. This is what keeps Workers out of the data path.
- **Isolation:**
  - Metadata rows carry `owner_id`, and every query filters on it, checked in one place in the code.
  - Chunks on phones are opaque, named by hash, and unaware of users. A phone can't list "user B's files" because it doesn't know what they are.
  - **Content-addressed deduplication across users leaks information** (it can reveal that user B has file X). Scope chunk IDs per user, e.g. HMAC(user_key, content), or disable cross-user dedup.
- **End-to-end encryption** (strongly recommended for a later phase):
  - Encrypt chunks on the client with per-user keys before upload.
  - Then a stolen phone, a compromised coordinator, **or you as admin** cannot read the other user's files. That fixes the admin-privacy limitation we discussed for Nextcloud.
  - The cost is that **key loss means data loss**, and the browser needs a secure context (another point for WebRTC over plain-HTTP-from-phone).
- **Transport security:** WireGuard (Tailscale) or DTLS (WebRTC) encrypt data in transit.
  - For WebRTC, the DTLS certificate fingerprints travel through *authenticated* signaling. That prevents man-in-the-middle attacks as long as the coordinator is trusted.
  - With end-to-end encryption, even a compromised coordinator can only deny service; it can't read files. [A]

### Q7. Interrupted uploads, integrity, reconnection

The proposed protocol (the tus and copyparty up2k designs informed it):

1. **Split files into chunks** (e.g. 8–16 MB) and hash each one with SHA-256 or BLAKE3. A chunk's ID is its hash, or the user-scoped HMAC from Q6.
2. **Upload session:** the client asks the coordinator to create an upload. The coordinator returns the **placement** (which nodes) plus capability tokens.
3. **Idempotent chunk PUT:**
   - The node writes to a temp file, verifies the hash, fsyncs, and renames atomically into place. Only then does it acknowledge.
   - A duplicate PUT is a no-op.
   - A `HAS` query lets a resumed upload skip chunks the node already holds.
   - This makes interrupted uploads resumable from any point, even after a browser or phone restart.
4. **Commit:** only after the required replicas acknowledge does the client commit the file version to D1 as a single atomic write (one manifest row plus a directory entry). **A file never appears in the listing until it is complete.**
5. **File versions are immutable.** An edit creates a new version, which gives you version history cheaply.
6. **Garbage collection:** chunks with no committed manifest are deleted only after a grace period, e.g. 7 days. That way an in-progress upload is never collected.
7. **Reconnection:** a returning node re-authenticates and reports a compact summary of its chunk inventory. The coordinator compares that with expected placement and queues repairs.
8. **Scrubbing:** each node periodically re-hashes its chunks and reports mismatches. The coordinator re-copies a bad chunk from its replica.

Existing pieces to reuse: the **tus** protocol, with `tus-js-client`/Uppy on the browser side [V]. Its core supports resume-from-offset, and it has a checksum extension [V]. Copyparty's up2k shows the same per-chunk-hash approach works in practice on Termux [C].

### Q8. Preventing data loss when a phone dies, is reset, or disappears

- **Replication factor 2 for important data.** Each chunk is stored on both phones.
  - If one phone is offline, **writes go to the available phone and the file is marked "under-replicated"**. A repair job copies it when the other phone returns.
  - Show this state clearly in the UI.
  - Note that Garage's 2-node "consistent" mode *refuses* writes when one node is down [V]. That's the opposite of what you want, and part of why I don't recommend Garage here.
- **A per-folder policy** is honest about the capacity trade-off:
  - "Important": 2 copies.
  - "Bulk / replaceable": 1 copy, with a big warning.
- **Replacing a node:** enroll a new phone, mark the old one dead, and the coordinator re-replicates everything that lost its second copy.
- **Metadata survives** because it lives in D1, not on the phones. Also export a periodic metadata snapshot to the phones, so you can rebuild if the Cloudflare account is ever lost.
- **A same-building disaster** (fire, theft, power surge) defeats two phones. **Important files need an off-site third copy.** Free options: a scheduled encrypted export to a free cloud quota or to a family member's device. Small, but enough for the truly irreplaceable files. Exact free quotas are [A → verify at Phase 4].
- **Keep the earlier rule:** no important file has the phones as its only copy until replication *and* backup are proven by a restore test.

### Q9. Existing open-source projects

| Project | What it solves | Fit |
|---|---|---|
| **Syncthing** (Android app now maintained at `researchxxl/syncthing-android` after Catfriend1 retired [C]) | Device-to-device sync, NAT traversal, relays. Can treat a phone as an "untrusted (encrypted) device" [A]. | **Strong zero-code baseline**: full mirroring to both phones today. But no web UI, no pooling, no coordinator. |
| **copyparty** | Single-node web file server; **runs on Termux** [V/C]; resumable chunked uploads with per-chunk hashes [C]. | **Phase 0**: a usable single-phone cloud over Tailscale within an hour. Not multi-node. |
| **Garage** | Geo-distributed S3 with replication [V]; 1 GB RAM minimum [V]. | Poor fit: 2-node consistent mode blocks writes when one node is down [V]; no Android build; built for always-on servers. Worth reading for design ideas. |
| **Tahoe-LAFS** | Client-side encryption plus erasure coding over **untrusted** storage servers [V]. | The closest conceptual match, but heavy (Python), little control over placement [V], no mobile UI. **Study it; don't deploy it.** |
| **tus / tusd / tus-js-client / Uppy** | Resumable upload protocol and clients [V]. | Reuse in the browser client. |
| **Pion** (Go WebRTC) | WebRTC on Android/Go [V]. | Phone-side transport for the WebRTC phase. |
| **rclone** | crypt/union/chunker remotes, `serve webdav` [A]. | Useful client and backup tool (e.g. the off-site copy); not the pool itself. |
| **Tailscale** | Mesh VPN, NAT traversal [V/C]. | Phase 1 transport. |

**Conclusion:** no project does "multi-user, coordinator-on-Cloudflare, phones as replicated chunk stores, direct browser access". The novel part, and the open-source opportunity, is exactly the **coordinator + node protocol + Android node app**.

---

## 3. Architectures compared

### A. Tailnet nodes + cloud coordinator
Phones run a node daemon and join Tailscale. Clients also run Tailscale. The coordinator lives on Workers + D1. Each phone also acts as a **gateway**, serving the web UI and a WebDAV endpoint for the unified namespace, so clients can reach any online phone.

### B. WebRTC nodes + cloud coordinator
- Phones run a node app holding an outbound WebSocket to a Durable Object.
- The browser web app is served from Workers static assets over HTTPS.
- The browser and phone connect with WebRTC data channels, using STUN, with Cloudflare TURN as fallback.
- Nothing needs to be installed on client devices.

### C. Cloudflare Tunnel relay
Phones run `cloudflared` and a file server, and the coordinator routes clients to each phone's public hostname. *(Included for comparison.)*

### D. Syncthing mirror (no custom code)
Syncthing syncs laptop folders to both phones, each phone holding an encrypted copy. *(Baseline for comparison.)*

| | A. Tailnet | B. WebRTC | C. CF Tunnel | D. Syncthing |
|---|---|---|---|---|
| Direct transfers | Yes (DERP relay fallback) | Yes (TURN fallback) | **No**, via Cloudflare edge | Yes (relay fallback) |
| Works from any browser, no install | **No**, needs Tailscale | **Yes** | Yes | No web access |
| Browser secure context (in-browser crypto, passkeys, PWA) | **No** without a paid domain | Yes | Yes | n/a |
| Unified pool / multi-user | Yes (custom) | Yes (custom) | Yes (custom) | No |
| Cost | $0 | $0 up to 1 TB/mo of relayed traffic; payment-method question open | $0 + **domain (paid)**; **ToS risk for large files** | $0 |
| Third-party dependency | Tailscale (free personal plan) | Cloudflare only | Cloudflare | Syncthing relays (community) |
| Custom code | Medium | **High** (WebRTC on Android) | Low–medium | None |
| Operations | Moderate: VPN on every device, ACLs | Moderate: signaling, TURN, NAT debugging | Low | Low |
| Open-source friendliness | Medium | **High** | Low (ToS, domain) | n/a |
| Main security risk | Tailnet ACL misconfiguration | Signaling integrity / DTLS fingerprint binding | TLS terminates at Cloudflare (it sees plaintext unless end-to-end encrypted) | Device compromise |

---

## 4. Recommendation

**A coordinator on Cloudflare plus phone nodes, with a transport-agnostic chunk protocol. Ship over Tailscale first (A), then add WebRTC (B) as a second transport.**

Why this order:
- **A** gets you a working, reliable pool with the fewest unknowns. Tailscale handles NAT and encryption, so your effort goes into the hard-but-learnable parts: the coordinator, the protocol, replication and Android survival.
- **B** then removes the "install Tailscale everywhere" requirement and unlocks secure-context browser features, including end-to-end encryption. That's what makes it a product other people can use.
- Because the chunk protocol (`PUT/GET/HAS chunk` + capability tokens) doesn't care about transport, B is an addition, not a rewrite.
- C is rejected (not direct, ToS risk, paid domain). D is a fallback if the custom build stalls.

### Component by component

1. **Coordinator API** (Cloudflare Worker, TypeScript)
   - Responsibilities: user sessions, the file and folder tree, upload sessions, placement decisions, signing capability tokens, node enrollment, the repair queue.
   - It never handles file bytes.
2. **Metadata database** (D1, SQLite)
   - Tables: `users`, `nodes(id, pubkey, capacity, last_seen)`, `folders`, `files`, `versions(manifest_json, size, replicas_ok)`, `chunk_locations` (or per-node inventory summaries), `upload_sessions`, `repair_jobs`.
   - Designed to keep row writes low.
3. **Presence and signaling hub** (one Durable Object, SQLite-backed)
   - Phones hold hibernating WebSockets here, which gives live online/offline status.
   - In phase B it also relays WebRTC offers and answers.
4. **Scheduled jobs** (Cron Triggers [A])
   - Mark stale nodes offline, schedule repairs, garbage-collect expired upload sessions.
5. **Node daemon** (Go, a single static binary)
   - A chunk store: atomic writes, hash verification, `HAS`/`PUT`/`GET`/`DELETE`.
   - Verifies capability tokens.
   - Reports heartbeats and inventory.
   - Runs a scrubber and executes repairs (phone-to-phone copies).
   - Also serves the gateway: the web UI and WebDAV for the unified namespace.
   - Runs in **Termux first**, and is later embedded in the Android app via gomobile [A: feasibility to confirm].
6. **Android node app** (Kotlin, later)
   - A `specialUse` foreground service, boot start, battery-optimization exemption request, MIUI setup guide screen, storage outside the app sandbox, and enrollment by QR code.
7. **Clients**
   - Phase A: a web UI served by any phone over the tailnet, plus WebDAV for native file managers.
   - Phase B: an HTTPS web app on Workers using WebRTC, with tus-style resumable chunking and optional end-to-end encryption.
   - A dedicated Android client app is optional and late.
8. **Off-site backup job**
   - A scheduled, encrypted export of "Important" folders plus D1 metadata snapshots to a free external quota.

---

## 5. Realistic MVP scope

**In:**
- Two users, with login through Cloudflare Access or passkeys.
- Two phone nodes running the Go daemon in Termux over Tailscale.
- Upload/download/list/delete/rename via a web UI served by the phones, plus WebDAV for mobile file managers.
- Resumable chunked uploads with per-chunk hashes.
- Replication factor 2 by default, with under-replicated state shown and repair when a node returns.
- Node online/offline status.
- Periodic scrubbing.
- Manual off-site export of the metadata snapshot.
- A documented restore drill: delete a phone's data, then watch it re-replicate.

**Out (later):**
- WebRTC/browser-without-VPN access.
- End-to-end encryption.
- The Android node app (Termux first).
- Sharing between users.
- Per-folder 1-copy policy.
- Thumbnails/previews, search, versions UI.
- More than 2 nodes, erasure coding.

**Size estimate** [A]: for someone learning as they go, roughly **6–10 weeks of part-time work** for the MVP after Phase 0. Most of the time goes into node robustness and replication edge cases, not the UI.

---

## 6. Biggest technical risks

1. **The phones won't stay up** (MIUI killer, phantom processes, thermal throttling, crashes). → Phase 0 measures this before anything is built. If the POCO X2 can't hold a service for a week, it changes the plan.
2. **Battery swelling or fire** on phones charging 24/7. → Charge limiting, placement, inspection. Not optional.
3. **Data loss through bugs in your own replication/commit logic.** → Immutable chunks, verify-before-ack, commit-after-replicas, **restore drills**, off-site copy. And no important data until the drills pass.
4. **Hitting D1's free write limit** (queries fail, not throttle) [V]. → Write-frugal schema, budget alarms, graceful read-only mode.
5. **Mobile-network NAT** (phase B): some client/phone pairs need TURN [C]. The TURN billing setup is unverified [A].
6. **Low phone throughput** (WebRTC/SCTP on old hardware, FUSE overhead on shared storage) [T]. → Benchmark early.
7. **Browser secure-context limits** in Architecture A: the phone-served HTTP UI can't do client-side encryption. → Accepted for the MVP; resolved in phase B.
8. **Free-tier and terms changes** (Cloudflare, Tailscale). → Keep the coordinator portable: plain SQLite schema, standard HTTP API, no proprietary features in the core protocol.
9. **Scope creep.** Distributed storage is a deep field. → No erasure coding, consensus or many-node features until the 2-node version has run for months.

---

## 7. Phased roadmap

**Phase 0: Prove the phones (about 1 week, no custom code)**
- Identify both phones: model, Android version, free storage, battery health.
- Install Termux (F-Droid/GitHub build), Tailscale and copyparty on one phone.
- Apply the MIUI and phantom-process fixes.
- Log uptime for 7 days with a heartbeat script.
- Measure transfer speed over Wi-Fi and mobile data.
- *Exit criteria:* uptime % per phone, throughput numbers, and a go/no-go per phone. You get a usable single-phone cloud along the way. **Not for important-only copies.**

**Phase 1: Coordinator skeleton**
- Workers + D1 schema, user auth, node enrollment with device keys, heartbeat/presence, admin status page.
- *Exit:* both phones show online/offline correctly through reboots.

**Phase 2: Single-node chunk store**
- Go daemon: chunk PUT/GET/HAS with atomic writes, capability tokens, upload sessions, commit, download, web UI.
- *Exit:* a deliberately interrupted multi-GB upload resumes and verifies.

**Phase 3: Two-node replication**
- Placement, replication factor 2, under-replicated state, repair on reconnect, scrubbing, GC.
- *Exit:* a scripted chaos test (kill/offline/wipe a node mid-upload) passes with zero corruption, plus a restore drill.

**Phase 4: Make it usable and safe**
- WebDAV gateway, second user, quotas, off-site encrypted backup, monitoring/alerts.
- *Exit:* both users live on it for a month; backup restore tested.

**Phase 5: Android node app**
- Kotlin wrapper with a `specialUse` foreground service, boot start, setup wizard, QR enrollment.

**Phase 6: WebRTC transport + end-to-end encryption**
- Durable Object signaling, Pion on the node, browser client on Workers, TURN fallback, client-side encryption.
- This is the point to open-source the project publicly.

**Phase 7+ (only with a clear reason):** more than 2 nodes, smarter placement, erasure coding, sharing, a native client app.

---

## 8. Optional paid alternatives (not dependencies)

- **A domain (~$10/yr) [A]:** real HTTPS on phones in Architecture A (secure context), named Cloudflare Tunnels, nicer URLs.
- **Workers Paid ($5/month minimum) [V]:** removes most limits if D1 writes ever become a problem.
- **TURN above 1 TB/month: $0.05/GB [V].**
- **Paid off-site storage:** larger backup quota for the third copy.

---

## 9. Open questions for the user

1. Which two phones exactly (model, Android version, storage size, battery condition)? *(This decides Phase 0.)*
2. Expected data volume per user, and how much of it is irreplaceable (photos?) vs. replaceable.
3. Is installing Tailscale on every client device acceptable for the MVP?
4. Is a ~$10/yr domain acceptable as an *optional* upgrade, or is $0 strict?

---

## 10. Sources

**Cloudflare**
- Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- Workers pricing: https://developers.cloudflare.com/workers/platform/pricing/
- D1 pricing: https://developers.cloudflare.com/d1/platform/pricing/
- D1 free-tier enforcement (2026-09-01): https://developers.cloudflare.com/changelog/post/2026-09-01-d1-free-tier-limit-enforcement/
- D1 FAQ: https://developers.cloudflare.com/d1/reference/faq
- Durable Objects pricing: https://developers.cloudflare.com/durable-objects/platform/pricing
- Durable Objects limits: https://developers.cloudflare.com/durable-objects/platform/limits
- Durable Objects free tier: https://developers.cloudflare.com/changelog/2025-04-07-durable-objects-free-tier
- Realtime TURN FAQ: https://developers.cloudflare.com/realtime/turn/faq/
- Realtime pricing: https://developers.cloudflare.com/realtime/pricing/
- TURN/SFU product page: https://www.cloudflare.com/products/turn-sfu/
- Service-Specific Terms: https://www.cloudflare.com/service-specific-terms-application-services
- Terms of service update blog: https://blog.cloudflare.com/updated-tos/
- Delivering videos with Cloudflare: https://developers.cloudflare.com/fundamentals/reference/policies-compliances/delivering-videos-with-cloudflare/
- Zero Trust / Access plans: https://www.cloudflare.com/plans/sase-zero-trust.md
- Tunnel downloads: https://developers.cloudflare.com/tunnel/downloads/

**Android**
- Foreground service timeouts: https://developer.android.com/develop/background-work/services/fgs/timeout
- Foreground service types: https://developer.android.com/develop/background-work/services/fgs/service-types
- Android 14 required FGS types: https://developer.android.com/about/versions/14/changes/fgs-types-required
- Phantom processes (agnostic-apollo): https://github.com/agnostic-apollo/Android-Docs/blob/master/en/docs/apps/processes/phantom-cached-and-empty-processes.md
- dontkillmyapp, Xiaomi: https://dontkillmyapp.com/xiaomi
- AdGuard background work guide: https://adguard.com/kb/adguard-for-android/solving-problems/background-work/

**Termux**
- termux-app repo: https://github.com/termux/termux-app
- Google Play build announcement: https://github.com/termux/termux-app/discussions/4000
- cloudflared on Termux (gist): https://gist.github.com/Erisa/4015ae12211434b8f2f64ac1d731b830

**Tailscale**
- Pricing: https://tailscale.com/pricing
- Pricing FAQ: https://tailscale.com/docs/reference/faq/pricing
- Pricing v4 blog: https://tailscale.com/blog/pricing-v4

**Open-source projects**
- Syncthing Android: https://github.com/researchxxl/syncthing-android
- copyparty: https://github.com/9001/copyparty
- Garage: https://garagehq.deuxfleurs.fr/
- Garage configuration reference (replication/consistency): https://garagehq.deuxfleurs.fr/documentation/reference-manual/configuration/
- Tahoe-LAFS architecture: https://sources.debian.org/src/tahoe-lafs/1.20.0-6/docs/architecture.rst
- Tahoe-LAFS paper: https://eprint.iacr.org/2012/524
- tus protocol: https://tus.io/protocols/resumable-upload
- Uppy tus docs: https://uppy.io/docs/tus/
- Pion WebRTC: https://github.com/pion/webrtc
- webrtc-rs throughput post: https://webrtc.rs/blog/2026/07/18/from-13-mbps-to-beating-pion

**WebRTC / NAT**
- bloggeek NAT glossary: https://bloggeek.me/webrtcglossary/nat
- TURN usage (fippo): https://medium.com/@fippo/what-kind-of-turn-server-is-being-used-d67dbfc2ff5d
- libp2p hole-punching study: https://arxiv.org/pdf/2604.12484
