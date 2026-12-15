# Progress

## Current state (2026-12-02): requirements changed, research done, awaiting decisions

**Direction change (user, 2026-12-02):** the project is now a **free, phone-hosted cloud**. Two Android phones are the actual storage. A Cloudflare Workers + D1 coordinator handles metadata. The PC is **not** a runtime dependency after development. The earlier plan (Nextcloud + Docker on this PC, "Stage A") is **paused/superseded**, and the Virtual Machine Platform task below is no longer needed for the runtime.

Research is complete: see [RESEARCH.md](RESEARCH.md). The recommendation is a Cloudflare coordinator plus phone node daemons with a transport-agnostic chunk protocol: Tailscale first, then WebRTC. It is **not yet confirmed by the user**. Nothing has been implemented.

**Update 2026-12-04:** only **one 64 GB phone** is available, and Google Photos–like features plus a Takeout migration are now in scope. See [RESEARCH-2.md](RESEARCH-2.md), which replaces RESEARCH.md §4 and §7.
- Proposed (not yet confirmed): Ente for photos, running on the phone (Postgres + museum).
- An S3 gateway (versitygw) is the stable seam. Our custom multi-node pool later plugs in behind it.
- The Cloudflare coordinator handles node registry, health and the location index.
- Immich was evaluated and rejected for this hardware.

**Answers received (2026-12-04):** the phone is an itel A50 (Android 14 **Go edition**, "4 GB" RAM, 64 GB). Libraries are about 7–8 GB per user. Charging-only upload is dropped. See [DECISIONS.md](DECISIONS.md). Still open: whether one-time PC use for the Takeout import is OK.

**Phase 0, step 1 done (2026-12-05, read via ADB):**

| Fact | Value | Meaning |
|---|---|---|
| Model | itel A667LP (marketed as A50), Unisoc T603, 8 cores | |
| OS | Android 14 **Go edition** (SDK 34), patch 2026-04-05 | `ro.config.low_ram=true`, so expect stricter memory/background killing |
| ABI | `arm64-v8a` (+32-bit), kernel `aarch64` | **64-bit OK**: standard arm64 binaries and builds |
| RAM | 3.9 GB physical, ~1.9 GB available at idle; ~2.9 GB swap ("extended RAM"; type unknown, `/proc/swaps` denied) | Budget for our services: aim for **< 1 GB total** |
| Storage | 52 GB `/data`, **47 GB free** | ~16 GB of libraries fits with headroom |
| Battery | health GOOD, 29 °C, 87% | Fine. Monitor temperature once running 24/7 |
| Bootloader | locked, OEM unlock not allowed | **Stays stock Android.** It doubles as the test device for the open-source stock-Android path |
| Background killers | Transsion **PhoneMaster** (`com.transsion.phonemaster`), `com.transsion.standby`; phantom-process monitor at default (on) | Must be configured in Phase 0 step 2 |
| Installed | No Termux, no Tailscale | |

**Phase 0, step 2a done:** Termux 0.119.0-beta.3 (GitHub build) installed via `adb install`; runs as arm64; bootstrap unpacked.
**Phase 0, step 2b done (verified via ADB after reboot, 2026-12-05):**
- Termux on the Doze exemption list (`user,com.termux`); standby bucket `5` (EXEMPTED).
- `settings_enable_monitor_phantom_procs=false`.
- TermuxService running as a foreground service.
- Phone Master set to allow Termux. This can't be read over ADB; the uptime test will prove it.

**Phase 0, step 2c done:** Termux:Boot 0.8.1 installed and registered for `BOOT_COMPLETED`. `pkg upgrade` done. Wake lock held.
**Phase 0, step 2d done (2026-12-05):** Termux:API installed, plus the `termux-api` and `jq` packages.
- The scripts live in the repo at `node/phase0/`. They are pushed to the phone via `adb push` + `run-as com.termux cp` (the GitHub Termux build is debuggable).
- They are installed at `~/bin/heartbeat.sh` and `~/.termux/boot/start-node.sh`.
- **Verified:** after `adb reboot`, with no user interaction, the log gets a BOOT line, then minute lines with battery %, temperature, plug state and internet status.
- Gotcha: commands run via `run-as` lack Termux's PATH and environment, so start Termux programs via Termux:Boot or the Termux app, not `run-as`.

**Second phone found (2026-12-05):** realme C11 (RMX2185), Helio G35 (MT6765), Android 10, 2 GB RAM, 32 GB.
- Role: a future **storage-only node #2** (too little RAM for Ente/Postgres); could hold a second copy of both libraries.
- Bootloader unlock is unofficial only: Deep Testing support is unconfirmed, mtkclient is risky. Only unofficial Android 11 ROMs exist, and no postmarketOS port was found.
- **Plan: stock Android first**, with the same heartbeat test in parallel. Consider unlocking only if stock proves unreliable.
- **Done 2026-12-05 (via ADB):**
  - Read: build `RMX2185_11_A.109`, security patch **2022-08-05**, 1.8 GB RAM, `/data` 20 GB, battery health Good. Bootloader locked, OEM unlock not allowed. No accounts. Load average of ~30 is cosmetic: MediaTek kernel threads idle in state D.
  - **Factory reset**, approved by the user (the phone held no data). Afterwards: 1.3 GB used, 18 GB free. No Google account signed in.
  - **Debloat:** 46 packages removed with `pm uninstall --user 0` (list and restore command in [node/phase0/realme-c11-debloat.txt](node/phase0/realme-c11-debloat.txt)). `com.heytap.themestore` refused removal. Available RAM went from ~670 MB to ~870 MB+.
  - Installed Termux 0.119.0-beta.3, Termux:API, Termux:Boot (same GitHub APKs as the itel), plus the `termux-api` and `jq` packages. `pkg upgrade` done via `run-as` with Termux's environment set explicitly. Scripts deployed as on the itel. Doze whitelist set for all three Termux apps. (The phantom-process setting doesn't exist on Android 10.)
  - **realme gotcha:** the boot broadcast is blocked until each app's info page → **Battery usage** has **"Allow auto launch"** and **"Allow background activity"** turned ON. Set for Termux, Termux:API and Termux:Boot. The ROM also runs HANS (`sys.hans.enable=true`), athena and oppoguardelf; with these switches on, none of them touched Termux.
  - **Verified:** after `adb reboot` with no interaction: BOOT line, wake lock held, heartbeat every ~62 s, `net=1`. A 6-minute screen-off test passed (never frozen).
- **Current:** 7-day uptime test on the wall charger, in parallel with the itel.
- **Git Bash gotcha:** `adb push x /data/local/tmp/` gets rewritten into a Windows path. Set `MSYS_NO_PATHCONV=1` first.

**Phase 0, step 3: first uptime run failed, then fixed (2026-12-05).**
- **Symptom:** the log had a **799-minute gap** (00:51 → 14:10). There was no reboot, and the heartbeat process was still alive.
- **Cause:** Transsion's **"Hiber"** hibernation service (inside `system_server`; `ro.tran.hiber.support=1`, `init.svc.hiber`) froze Termux about 25 s after it left the foreground or the screen went off:
  - It moved the whole Termux uid into the cgroup-v1 freezer `/dev/freezer/frozen`. Processes there show state `D` with wchan `__refrigerator`.
  - It proxied Termux's alarms, jobs and services and dropped its wake lock.
  - It **destroyed its network sockets** (`socketDestroy`). That would also break any server running in Termux.
  - AOSP's own freezer is off on this ROM (`use_freezer=false`), so `dumpsys activity` reports `Apps frozen: 0`. Look for `Hiber/*` tags in logcat instead.
- **What did NOT help:**
  - Doze whitelist, standby bucket EXEMPTED, foreground service, Phone Master auto-start.
  - Battery Lab per-app "No Restrictions" (the setting is saved but Hiber ignores it).
  - Turning Power Boost off.
- **Fix:** Settings → Battery Lab → Battery Saving Settings → **"Power Saving Management For Apps" master switch OFF**.
  - Logcat confirms: `enableHiber: enable=false` → `unfreeze uid … reason:HiberDisabled`.
  - It survives a reboot.
  - Power Boost was also left off; Termux, Termux:API and Termux:Boot are set to "No Restrictions".
- **Verified:** 6 minutes screen-off on USB, never frozen. After an `adb reboot`, Termux:Boot re-took the wake lock (`termux:service-wakelock`) and the heartbeat logs every minute with `net=1`.
- **Side incident:** Wi-Fi was found off (14:35:58, right after the Power Boost tile was toggled). The heartbeat correctly logged `net=0`. Wi-Fi was turned back on.
- **Open-source note:** node setup docs for Transsion phones (itel/Tecno/Infinix) must include this switch. A health check could detect the freeze by checking `/proc/self/cgroup` for `freezer:/frozen`.

**Day-1 check (2026-12-06), both phones:**
- **No reboots and no kills;** the heartbeat processes survived. Temperature 23–35 °C.
- **But the logs are full of gaps.** The itel has 76 data lines in 25 h, the realme 241.
- **Cause 1 (setup):** from ~19:20 on 12-05 the phones were unplugged on purpose. The user doesn't have spare chargers. They spent ~20 h on battery and lost only 3%, which shows they were asleep.
- **Cause 2 (real bug):** both phones lost Termux's wake lock without killing Termux.
  - itel: the lock was held only 2 min 35 s after boot (appops). Even on the wall charger it then woke only every 10–15 min.
  - realme: it held the lock longer (minute-perfect on the charger), then lost it too. `oppoguardelf` posted an "AbnormalPowerConsumption" notification overnight.
  - Unplugging and replugging alone does **not** drop the lock; that was tested on both.
- **Fix:** [heartbeat.sh](node/phase0/heartbeat.sh) now runs `termux-wake-lock` every loop, so a dropped lock is re-taken at the next wake-up. It was deployed to both phones via copy-then-`mv` (a new inode, so the running bash isn't corrupted), followed by a reboot. Verified: lock held and logging every minute, including while unplugged.
- **Diagnostic:** the itel's `dumpsys power` keeps a wake-lock history (`ACQ`/`REL` lines with timestamps). Check it at the next review to see when and by whom the lock is released.
- **Old logs** are saved on-phone as `~/heartbeat-run1.csv`.
- **New requirement:** every storage node needs **permanent power**. On battery it either sleeps (unreachable) or drains flat, and these phones may not auto-boot after a dead battery. The power source is still open (old chargers / router USB / multi-port charger).

**Day-2 check (2026-12-07): wake locks, root-caused.**
- **The trigger:** a real unplug from the PC at 12-06 ~17:36 (screen on, then off). The itel's lock was released at exactly 17:36:44; the realme's ~5 min later.
- **Why the per-loop `termux-wake-lock` didn't help:** the lock is removed on the system side, so Termux still thinks it holds it and ignores the request.
- **New heartbeat:** it checks the real lock state via `dumpsys power` and forces unlock + lock when the lock is missing. It logs a 6th column `wl` (1 = held, 0 = missing and re-taken, x = can't check).
  - Needs `pm grant com.termux android.permission.DUMP`. Granted on both phones with user approval. The realme first needed **Developer options → "Disable permission monitoring"** turned on.
- **itel root cause:** Transsion's modified `PowerManagerService` logs `Force remove wakelock. package=com.termux … activeDuration=10050`. It removes Termux's lock ~10 s after every acquire while the screen is off.
  - Reproduced with `dumpsys battery unplug` plus screen off/on. That was later reset with `dumpsys battery reset`.
  - After that test it also force-removes **on USB power**. Possibly Termux got flagged. No exemption list was found in `dumpsys power`; the policy is hidden in the vendor framework.
- **realme:** it kept the lock through the simulated unplug and on USB (`wl=1`).
- **Side effect found and fixed:** `termux-wake-unlock` makes TermuxService stop itself when it has no sessions or tasks, so the service was recreated every minute. Fix: [start-node.sh](node/phase0/start-node.sh) now `exec`s the heartbeat, so it's a tracked Termux task. Verified: the service is created once and no longer churns.
- **Old logs** saved on-phone as `~/heartbeat-run2.csv`.
- **itel fix (user-approved):** `settings put global stay_on_while_plugged_in 7` ("Stay awake": the screen never sleeps while plugged) and brightness at the minimum (`screen_brightness 1`, auto off).
  - 8-minute test: the phone stayed Awake, the heartbeat had no gaps, and no new force-removes appeared. One lock drop was re-taken within a minute.
  - **Limit:** this works only while plugged in. On battery the itel sleeps.
  - Undo: `settings put global stay_on_while_plugged_in 0`.

**Phase 1, step 1: Tailscale on both nodes (2026-12-07).**
- Installed the official Tailscale-signed APK `tailscale-android-universal-1.106.4.apk` from pkgs.tailscale.com, SHA-256 verified against the published `.sha256`.
  - It does **not** auto-update; update it by hand.
- The user signed both phones in. They appear as `node-itel` (<itel-tailnet-ip>) and `node-realme` (<realme-tailnet-ip>).
  - The PC reaches both directly over the LAN (`tailscale ping`, 10–200 ms, no relay).
  - The realme needed Chrome temporarily for the login (`cmd package install-existing com.android.chrome`); it was removed again afterwards.
- **Survival settings:**
  - Doze whitelist `+com.tailscale.ipn` on both.
  - **Always-on VPN** on both: `settings put secure always_on_vpn_app com.tailscale.ipn`, with lockdown **off**, so normal internet still works if Tailscale is down.
  - realme: Tailscale's Battery usage switches set (auto launch on; background activity on, which needs a confirmation dialog).
- **Verified:** after rebooting both with no interaction, both rejoined the tailnet, answered `tailscale ping` from the PC, and the heartbeats resumed (`wl=1`).

**Phase 1, step 2: SSH into both nodes over Tailscale (2026-12-07).**
- `openssh` is installed in Termux on both phones. sshd listens on port **8022**, because non-root apps can't bind ports below 1024.
- **PC key:** `~/.ssh/personal_cloud_nodes` (ed25519, no passphrase so scripts can use it; add one with `ssh-keygen -p`).
  - Only its `.pub` is on the phones, in `~/.ssh/authorized_keys` (700/600).
  - The user's existing `id_ed25519` and `~/.ssh/config` entries were left untouched.
- **sshd drop-in:** [sshd-personal-cloud.conf](node/phase1/sshd-personal-cloud.conf) → `$PREFIX/etc/ssh/sshd_config.d/personal-cloud.conf`.
  - Passwords and keyboard-interactive are off; keys only.
  - `AllowUsers *@100.64.0.0/10 *@127.0.0.1` means tailnet or on-phone only. This is used instead of `ListenAddress` because the Tailscale IP may not exist yet when sshd starts at boot.
- **Autostart:** [start-node.sh](node/phase0/start-node.sh) runs `pgrep -x sshd || sshd` before `exec`ing the heartbeat.
- **PC `~/.ssh/config`:** entries `node-itel` and `node-realme` (tailnet IP, port 8022, `IdentitiesOnly`).
  - Host keys were pinned into `known_hosts` from values read over USB/adb, not trusted on first use.
  - itel ED25519 `<itel-hostkey-fingerprint>`
  - realme ED25519 `<realme-hostkey-fingerprint>`
- **Verified after an unattended reboot of both phones:**
  - `ssh node-itel` and `ssh node-realme` log in. sshd and the heartbeat were both started by Termux:Boot (~1 min after boot).
  - Password login is refused (`Permission denied (publickey)`).
  - A key login to the LAN address (<itel-lan-ip> / <realme-lan-ip>) is refused.
- **Gotcha:** with `MSYS_NO_PATHCONV=1`, give `adb push` Windows paths (`cygpath -w`). Otherwise Git Bash hands adb `/c/...` paths, which it can't open.
- Usage: `ssh node-itel 'tail ~/heartbeat.csv'`. Files: `scp -P 8022`, or `sftp node-itel` (port comes from the config).

**Phase 1, step 3: the Ente server on the itel (2026-12-07). The server is running; accounts are not created yet.**
- **Everything is built and run natively in Termux.** No proot, no PC.
  - Termux packages: `postgresql` 18.7, `golang` 1.27.4, `libsodium`, `clang`, `pkg-config`, `git`.
  - Termux also packages **Garage** 2.6.0, the noted fallback S3 server, if versitygw ever fails.
- **Postgres:** [setup-postgres.sh](node/phase1/setup-postgres.sh).
  - Data in `$PREFIX/var/lib/postgresql`.
  - Listens on `127.0.0.1:5432` only. The unix socket uses trust; TCP needs a password, because every Android app can reach `127.0.0.1`.
  - Low-RAM tuning: shared_buffers 64 MB, max_connections 20. fsync and synchronous_commit stay on.
  - About 95 MB RSS.
- **versitygw v1.11.0:** built on the phone (`CGO_ENABLED=0`, `-p=2`, ~7 min) → `~/bin/versitygw`.
  - POSIX backend, `--fsync`. Objects are plain files in `~/cloud/s3/b2-eu-cen/`; xattrs work on `/data`.
  - Listens on `127.0.0.1:3200` and the Tailscale IP `:3200`.
- **museum:** sparse clone of `ente/ente` (`server/` only) at commit `1045049f` (2026-12-07; Ente has no server release tags).
  - Built with [build-museum.sh](node/phase1/build-museum.sh) (cgo + libsodium, ~5 min) → `~/src/ente/server/museum`.
  - **One local patch:** the Prometheus metrics server, hard-coded to `":2112"`, is bound to `127.0.0.1`.
  - The API listens on `http.host` = Tailscale IP `:8080`.
- **Config and secrets:** [setup-ente.sh](node/phase1/setup-ente.sh) generates on the phone, mode 600, in `~/.config/personal-cloud/`:
  - `db.env`, `s3.env`, `ente.env`
  - `museum.yaml`, symlinked into the server dir
  - `museum-users.yaml`, for sign-up codes and the admin. It is never overwritten.

  Existing secrets are never regenerated. **The user has seen `ente.env`, and it must be stored in a password manager** (recommended: Bitwarden free; alternatives: KeePassXC plus a file backup, or paper).
- **Supervisor:** [run-ente.sh](node/phase1/run-ente.sh), started in the background by start-node.sh.
  - Waits for the Tailscale IP and Postgres, then runs versitygw and museum, each restarted 10 s after a crash.
  - Creates bucket `b2-eu-cen` if it's missing.
  - Logs to `~/cloud/log/`, rotated at 20 MB.
  - A `flock` keeps it to a single instance.
- **Verified from the PC:**
  - `http://<itel-tailnet-ip>:8080/ping` → pong.
  - S3 on the tailnet → 403 without a signature.
  - Every port on the LAN address (8080, 3200, 2112, 5432) → refused, and 2112 is also refused on the tailnet.
  - **After a manual reboot (Termux can't reboot the phone itself):** all services came back unattended. museum answered ~10 s after the BOOT line (14:44). This BOOT line in the 7-day log was caused by us.
- **Sign-up codes:** [add-ente-users.sh](node/phase1/add-ente-users.sh) `email…`. The user runs it themselves, because a privacy guard blocks Claude from putting emails in commands.
  - It writes `museum-users.yaml` and restarts museum.
  - **Gotcha:** `pkill -x museum` matches nothing on Termux (the process shows as `./museum`); match with `-f '^\./museum$'`.
  - Never put `pkill -f <pattern>` inside an `ssh '…'` one-liner: the pattern matches the ssh session's own command line and kills it. Use [restart-ente.sh](node/phase1/restart-ente.sh), which kills by PID with anchored patterns.
- **User 1 signed up 2026-12-07 15:01** on the POCO X2 (Ente Photos 1.3.71, tailnet <owner-phone-tailnet-ip>), user_id `<ente-user-id>`.
  - The recovery key is saved in Bitwarden.
  - The plan is `free`, 10 GB, expiring **2126-12-07**: 100 *years*, not 100 days, so expiry is a non-issue.
  - Don't make storage unlimited: the disk (~45 GB) is shared with Postgres, and a full disk risks the key database. Pick a per-user limit instead.
- **Upload bug fixed: `--disableotmp`.**
  - Every PutObject returned 403 AccessDenied. The cause was versitygw's O_TMPFILE + `linkat`, which Android SELinux forbids (debug log: `link tmpfile … permission denied`).
  - With the flag, versitygw uses a named temp file plus an atomic rename.
  - Found by adding `--access-log ~/cloud/log/versitygw-access.log` (kept permanently). Debug switch: `touch ~/.config/personal-cloud/debug-versitygw` + restart-ente.sh.
  - Hand-testing S3 with curl also needs `-H "x-amz-content-sha256: <sha256>"` alongside `--aws-sigv4`.
- **First backup OK:** 6 screenshots (folder "abul") → 6 files + 6 thumbnails in the DB, 13 objects on disk. The extra one is an orphan from the failed tries; museum's remove-unreported-objects job cleans those up. Objects are verified encrypted (no PNG header).
- **To do in this step:**
  1. ~~A view/restore test on a second device~~ **Done 2026-12-07:** Ente desktop on the PC, logged in through the custom server; the 6 screenshots load and open.
  2. ~~Nightly backup~~ **Done 2026-12-07.** See [BACKUP.md](BACKUP.md) and decision D8.
     - [backup-ente.sh](node/phase1/backup-ente.sh): `pg_dump` + config, age-encrypted. Runs from crond at 03:30.
     - Destinations: the realme ([receive-backup.sh](node/phase1/receive-backup.sh), forced-command key) and Google Drive (rclone `gdrive:`, `drive.file` scope).
     - Results: the first runs gave `realme=ok drive=ok`. The cron test run passed. The restore drill into a throwaway DB passed (7 files / 14 keys).
     - The age private key is **only in Bitwarden**. The user verified it (MATCH), then it was deleted from the itel.
     - ~~rclone's shared Google client ID~~ **Resolved 2026-12-07:** own OAuth client, app published "In production" (see BACKUP.md).
       - Google required a home page + privacy policy before publishing. A public repo, **github.com/Jahin-Tazwar/drawercloud** (project name chosen: *drawercloud*), now serves them via GitHub Pages from `docs/`.
       - The repo holds **only** README + docs/ + .gitignore/.gitattributes so far. Publishing the rest needs a scrub first: tailnet/LAN IPs, device serials, Ente user IDs, host-key fingerprints in PROGRESS.md.
  - **Monitoring (2026-12-07), decision D11.**
    - **Config:** `~/.config/personal-cloud/alert.env` on both nodes (`NTFY_URL` = ntfy.sh private topic, `HC_PING_KEY` = healthchecks.io project ping key). `node-name` holds `itel` / `realme`.
    - [alert.sh](node/phase1/alert.sh): `notify` (ntfy, max once per 6 h per problem, plus an "OK again" message), `hc_ping` (healthchecks.io, auto-creates the check).
    - [node-health.sh](node/phase1/node-health.sh), crond `*/5` on both nodes. It checks:
      - heartbeat log stale > 5 min
      - free disk < 5 GB
      - battery ≥ 45 °C
      - running on battery
      - on the itel: museum `/ping`, Postgres, versitygw

      It then pings `<node>-alive`.
    - **healthchecks.io checks:** `itel-alive` and `realme-alive` (period 5 min, grace 10 min); `itel-backup` (cron `30 3 * * *` Asia/Dhaka, grace 1 h). Integration: ntfy.
    - **ntfy app gotcha:** "WebSocket not supported" on the user's phone. Fix: app Settings → Connection protocol → **JSON stream (HTTP)**. After that, high-priority pushes pop up live (verified).
    - realme now has `cronie` too; start-node.sh starts crond at boot on both nodes.
    - **End-to-end test passed (2026-12-07):**
      - At 17:11:45 the realme's check-ins were paused (cron line commented out). The DOWN alert reached the owner's phone by ~17:27.
      - They resumed at 17:36:57, and the UP alert **popped up by itself**.
    - **Owner phone (POCO X2, MIUI) gotcha:** at first, messages appeared only inside the ntfy app and not as notifications. Fixes:
      - all ntfy notification categories on
      - Autostart on
      - ntfy locked in Recents
      - Instant delivery on the topic
      - battery: No restrictions
  - **realme incident (found 2026-12-07 15:39):** Termux had been dead since 14:53, so there was no heartbeat and no sshd.
    - Cause: ColorOS **athena** "o-kill" sweep ~30 s after the screen turned off (`am_kill … com.termux … o-kill`). It killed Termux even as a foreground service.
    - **Fix: lock Termux and Tailscale in Recents** (user did this). Verified after a reboot: screen off, the sweep ran, Termux survived and the heartbeat continued.
    - realme node setup docs must include the Recents lock.
  - **Google Photos migration (2026-12-07):** Google Takeout imported with the Ente **desktop** app (Upload → Google Takeout).
    - **Bug: every desktop upload failed** (78 of 78). The access log showed `s3_Options 403 AccessForbidden`. The desktop/web apps are a browser engine and send a CORS **preflight** (OPTIONS) before each upload; the bucket had no CORS rule. The phone app doesn't preflight, which is why it always worked.
    - **Fix:** [set-cors.sh](node/phase1/set-cors.sh) PUTs a CORS rule on `b2-eu-cen` (needs `Content-MD5`, so `openssl-tool` is installed). [run-ente.sh](node/phase1/run-ente.sh) re-applies it on every start. After the fix the import ran clean (1,999/2,000 requests 200).
    - **Result:** 3,888 files / 8.4 GB imported. Locked Folder photos came along in the Takeout; the user hid them in Ente (Hide → visible only behind device unlock on the phone). Takeout files deleted from the PC afterwards.
    - **Camera backup re-uploaded duplicates.** Ente only skips byte-identical files, and Google's exported copies differ from the phone originals (compression and/or rewritten metadata). The user removed duplicates by hand and emptied the trash: **2,208 files / 5.2 GB** remain (10 GB quota). Freed objects are erased from disk 45 days later.
    - Google Photos stays the second copy of the photos (D5); the nightly backup covers the database, not the photo files.
  - **Open issue: Postgres connection slots.** `max_connections = 20` (low-RAM tuning) but museum's pool allows up to 80–100 open / 50 idle (`cmd/museum/main.go`). During the import museum held 17 connections and `pguser` was refused ("remaining connection slots are reserved for roles with the SUPERUSER attribute"). No visible failures yet; backups are unaffected (`pg_dump` runs as the superuser).
    - **Fixed 2026-12-08** (pool plan, Task 1):
      - `build-museum.sh` caps the pools at 6 + 3 open (2 + 1 idle).
      - Postgres raised to `max_connections = 30` via `ALTER SYSTEM`, which goes to `postgresql.auto.conf`; undo with `ALTER SYSTEM RESET`. That leaves room for a second (test) museum.
      - After the restart: `pguser` holds 4 connections, the password login works, and CORS was re-applied (200).
    - Still to confirm: ≤ 9 connections during a real upload.
  3. **User 2 signed up** (the brother's iPhone 13 Pro, on the owner's tailnet, with Ente "VPN On Demand"). His quota is 20 GB (D17). The backup was paused at 1.6 GB of ~14 GB on 2026-12-08, because iOS needs the Ente app open to upload.
  4. Remove the hardcoded codes, `disable-registration: true`, set `internal.admins`. Quotas are decided (D17).
- **Storage pool:**
  - Design and plan approved: [design/2026-12-07-storage-pool-design.md](design/2026-12-07-storage-pool-design.md) and [design/2026-12-08-storage-pool-plan.md](design/2026-12-08-storage-pool-plan.md), decisions D12–D17.
  - Tasks 0–1 are done. Go 1.27.4 is installed on the PC.

**The 7-day uptime test, run 4, on permanent power: 2026-12-07 14:16 to 2026-12-14 14:18 (+0600). Result: itel PASS, realme FAIL (see below).**
- **Power:** both phones are off the PC and on the user's permanent chargers.
  - The realme reports `PLUGGED_AC`.
  - The itel's charger reports as `PLUGGED_USB` (+540 mA, enough at idle). "Stay awake" (`7`) covers USB too, so `mStayOn=true`.
- **Logs:** each phone's `~/heartbeat.csv` begins with a `START` line. The previous runs are kept as `heartbeat-run1/2/3.csv`.
- **Check from the PC, no USB:** `bash node/phase0/check-uptime.sh` ([check-uptime.sh](node/phase0/check-uptime.sh)). It reports gaps over 3 min, BOOT lines, internet-down lines, wake-lock re-takes, unplugged lines and max temperature.
- **Power outage, 2026-12-08 05:35–11:53 (6 h 18 min); the router stayed up.** Both phones rode it out on battery with no reboot, and every service kept running.
  - **itel:** went from 100% to 86% with no heartbeat gaps. So Postgres, museum and versitygw stay up through a power cut.
  - **realme:** went from 100% to only 96%, because **ColorOS suspended Termux while it was unplugged**, despite the wake lock and the Recents lock. The heartbeat came only every 11–25 min (20 gaps), and the wake lock was re-taken 20 times. It went back to normal the moment power returned.
  - **For the pool:** during a power cut the realme will drop out (marked offline), and its full-size photos can't open until power returns. Uploads keep going to the itel. That's the designed "offline ≠ lost" path (spec §5.5), and chaos drill 3 should cover it.
  - The 2026-12-08 03:30 backup reached both the realme and Drive (3.3 MB). After the outage, all alerts are resolved on both phones.
- **Drive backup failed, 2026-12-15 03:30** (`realme=ok drive=FAIL`; the realme copy was fine). `rclone lsd gdrive:` gave `invalid_grant`: the 2026-12-07 sign-in expired exactly 7 days later, most likely because it was made before the Google app was switched to In production. Fixed the same day: `rclone config reconnect gdrive:` over an SSH tunnel, then a manual backup ended `realme=ok drive=ok`. Check Drive still works after 2026-12-22.
- **Second power cut, 2026-12-10 18:51–19:49.** Same pattern: the realme went silent on battery and `realme-alive` went DOWN, then check-ins resumed when power returned (verified: cron ran, a manual check-in got `OK`). No "up" notification arrived at first; the owner then enabled **up** notifications for the ntfy integration on healthchecks.io (2026-12-11).
- **realme: Termux killed while plugged in, 2026-12-11 ~11:50.** Last heartbeat before the kill: 100%, 23 °C, `PLUGGED_AC`, internet 1, wake lock 1. Termux was still locked in Recents. Tailscale stayed up (the PC saw it), but SSH was refused. The owner rebooted at ~14:50; everything came back via Termux:Boot.
  - **Suspected cause (unconfirmed):** ColorOS's power watchdog (oppoguardelf) killing Termux for "abnormal power consumption". A battery notification was showing, but the reboot cleared it before anyone read it. Next time: screenshot the notifications **before** rebooting.
  - **More evidence (2026-12-14):** a "Power consumption control: 1 app(s) consuming power in the background" notification was found, posted *after* the reboot (so probably the 17:40 4-min gap that day, not the kill itself). It names no app; tapping it opens App battery management, where Termux, Termux:API, Termux:Boot and Tailscale **already** have "Allow background activity" and "Allow auto launch" on. So the per-app switches don't stop this watchdog; likely trigger: Termux's permanent wake lock. Settings → Battery shows no separate switch for it. Open question for pool prep: find a way to exempt Termux (e.g. via ADB) or avoid the trigger.
  - **Second kill, 2026-12-15 ~04:47.** Last line `04:46:55, 100%, 24 °C, PLUGGED_AC, internet 1, wake lock 1`; the Termux wake-lock notification was gone (whole service killed), Termux still locked in Recents, and **no** power-consumption notification this time. Rebooted 14:28. Two kills in 4 days, both plugged in at 100%, so the cause is still open (the missing notification weakens the oppoguardelf theory). Next time: save the ADB kill log before rebooting (RUNBOOK step 4).
  - **Day-7 result (2026-12-14 14:18, 168.0 h):** itel **passes**: 0 gaps over 3 min, 1 boot (ours, at setup), max 35.6 °C, rode out both power cuts on battery (438 unplugged lines, no gaps). realme fails on this kill alone (power-cut gaps are external). Note: `check-uptime.sh` hides the downtime *before* a BOOT line (it resets its timer), so the 3 h kill didn't show as a GAP; fix later.
  - **Matters for the pool:** a killed Termux on the realme makes its stored photos unavailable until someone reboots it. If it recurs, look for a fix (e.g. a ColorOS whitelist we missed) before the realme holds real data.
  - Diagnosis method written up in RUNBOOK.md, "Diagnosing a node that's down". Lesson: `tailscale ping` timed out while SSH worked; test SSH, not ping.
- **User 2's iPhone off the tailnet (2026-12-10/11):** he turns Tailscale off because bKash refuses to run while any VPN is on. iOS Tailscale has no per-app split tunneling, and it wouldn't help anyway: bKash checks whether a VPN is active, not where its traffic goes. Proposed fix: an iOS Shortcuts automation (bKash opened → Tailscale Disconnect; bKash closed → Connect). Until then, his Ente backup only runs while he remembers to turn Tailscale back on.
- **Pass criteria at day 7:** no gaps over 3 min that we didn't cause; any reboot recovered by itself; temperature stays reasonable (under ~40 °C); the battery holds at ~100% with no unplugged lines.

*(Older note, superseded:)* the 7-day uptime test restarts on 2026-12-05 (~14:50), after the Hiber fix. The phone is on a wall charger, unplugged from the PC, screen off. Log: `~/heartbeat.csv` (columns: time, battery %, temperature °C, plug state, internet 1/0). Lines before 14:49 belong to the failed first run. Check gaps over 180 s, BOOT lines, `net=0` runs and maximum temperature at day 1 and day 7.

**Previous task (superseded): Phase 0, step 1.** Install Termux (GitHub universal APK) on the itel A50 and report the hardware facts: CPU architecture list (32- or 64-bit apps?), Go-edition low-RAM flag, real RAM and swap, free space on `/data`. Go edition may mean only 32-bit apps and harsher background killing, and the RAM figure may include "extended RAM", so all of this must be measured before building on it.

---

### Earlier state (superseded): Stage A, step 1 (prepare the server)

Nothing is installed or deployed yet. We were preparing Windows to run Linux containers.

## Environment inventory (checked 2026-12-02)

| Item | Finding | Implication |
|---|---|---|
| Server | the PC, Windows 10 Pro 22H2 (19045), Ryzen 5 3500X 6c/6t, 16 GB RAM | Enough for Nextcloud + Postgres + Redis |
| Firmware virtualization | Enabled | WSL 2 is possible |
| Hypervisor | **Not running** (`HypervisorPresent = False`) | Virtual Machine Platform is likely off, so WSL 2 can't run yet |
| WSL | WSL 3.0.5 installed; existing distro `Ubuntu` is **WSL 1** and stopped | Docker needs WSL 2. Don't convert or touch the existing distro without asking |
| Docker | Not installed | |
| Git | 2.47.0 | |
| Tailscale | 1.104.5 on this PC. Tailnet also has other personal devices (a Windows PC, an Android phone and an Android tablet) | Remote-access foundation already exists |
| Disk C: | 480 GB SATA SSD, **68.6 GB free** | WSL disk images live here by default |
| Disk D: | 128 GB SATA SSD, **39.6 GB free** | Project folder lives here |

**Capacity concern:** only about 108 GB is free across both drives. This needs to be weighed against how much the two users plan to store.

## Next task

(Updated 2026-12-07; the Windows/WSL task below this line of history is superseded by the phone-node architecture.)
1. **Done 2026-12-14:** 7-day uptime test (itel pass, realme fail on the ColorOS kill; details under run 4). Run the check with Git's bash: `& "C:\Program Files\Git\bin\bash.exe" node/phase0/check-uptime.sh` (plain `bash` in PowerShell may pick WSL's, whose ssh ignores `~/.ssh/config`). The realme fix is the hands-on exercise after walkthrough Module 3.
2. **System walkthrough (2026-12-11, about 2 weeks):** the owner learns the running system, including reading every script, before more pool work. Routine and checklist in `learn/walkthrough.md` (private, git-ignored). **The pool is paused here**: Tasks 0-3 are done on branch `pool`; Task 4 (placement) resumes after the walkthrough's Module 7.
3. **Lockdown:** remove the hardcoded codes, `disable-registration: true`, set `internal.admins`. Do this after user 2's backup finishes.

## Open questions

- Docker approach: Docker Engine inside a dedicated WSL 2 Ubuntu (recommended) vs Docker Desktop.
- How much data the two users expect to store, which decides whether the drive space is enough.
- Backup destination: it must be a device separate from this PC.
