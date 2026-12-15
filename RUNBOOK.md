# Runbook

How to run drawercloud day to day: what each alert means, how to check things, and how to fix the common problems.
Commands assume Git Bash on the PC with the SSH entries `node-itel` and `node-realme` (see PROGRESS.md, Phase 1 step 2).
Everything runs over Tailscale, so the PC must be on the tailnet.

## The nodes at a glance

| Node | Role | Runs |
|---|---|---|
| **itel** (`node-itel`) | Ente server + photo storage | sshd, heartbeat, Postgres, versitygw (S3, :3200), museum (Ente API, :8080), crond (backup 03:30, health every 5 min) |
| **realme** (`node-realme`) | Backup receiver (future storage node #2) | sshd, heartbeat, crond (health every 5 min) |

At boot everything starts from `~/.termux/boot/start-node.sh` via Termux:Boot. Nothing needs a tap or an unlock.

## Quick health check

```sh
ssh node-itel 'tail -3 ~/heartbeat.csv; tail -2 ~/cloud/log/backup.log; tail -3 ~/cloud/log/run-ente.log'
curl -s http://<itel-tailnet-ip>:8080/ping          # Ente API -> {"message":"pong"}
bash node/phase0/check-uptime.sh                     # gaps, reboots, temperature, power
```

Heartbeat columns: time, battery %, temperature °C, plug state, internet (1/0), wake lock (1 = held, 0 = was lost and re-taken).

## When an alert arrives (ntfy)

| Alert | Meaning | What to do |
|---|---|---|
| **`<node>-alive` is DOWN** (from healthchecks.io) | The node hasn't checked in for 15 min. | Follow **[Diagnosing a node that's down](#diagnosing-a-node-thats-down)** below. |
| **`itel-backup` is DOWN / failed** | The nightly backup failed or didn't run. | `ssh node-itel tail -5 ~/cloud/log/backup.log` shows which part failed. `realme=FAIL`: is the realme up? `drive=FAIL`: Google auth (see BACKUP.md "Known issues"). Fix it, then run `ssh node-itel ~/bin/backup-ente.sh` by hand. |
| **Ente server (museum) is not answering** | Photo backup is down. | `ssh node-itel 'tail -30 ~/cloud/log/museum.log'`, then `ssh node-itel ~/bin/restart-ente.sh`. |
| **Photo storage (versitygw) is not answering** | Uploads fail. | `ssh node-itel 'tail ~/cloud/log/versitygw.log ~/cloud/log/versitygw-access.log'`, then `restart-ente.sh`. |
| **The Ente database (Postgres) is down** | Everything Ente is down. | `ssh node-itel 'tail -30 $PREFIX/var/lib/postgresql/log/postgresql-*.log'`. Start it: `pg_ctl -D $PREFIX/var/lib/postgresql -l $PREFIX/var/lib/postgresql/startup.log start`. **Never delete files in the data directory.** |
| **Heartbeat log hasn't been written** | The heartbeat loop died (Termux partly killed). | Reboot the phone; that restarts the boot task cleanly. |
| **Only N GB free** | Disk filling up. | Stop adding photos. Check `du -sh ~/cloud/* $PREFIX/var/lib/postgresql`. A full disk can corrupt Postgres. |
| **Battery at ≥ 45 °C** | Too hot. | Improve airflow, remove the case, move it out of the sun. Sustained heat swells batteries. |
| **Running on battery** | Charger or cable problem / power cut. | Fix power. The itel can't hold a wake lock on battery, so it will go silent soon. |

A lasting problem alerts at most once every 6 hours. When it clears you get an "OK again" message.

## Diagnosing a node that's down

"`<node>-alive` is DOWN" only means healthchecks.io got no check-in for 15 minutes. A check-in arrives only if every link in this chain works:

```
power → phone awake → Wi-Fi/internet → Tailscale → Termux alive → cron → node-health.sh → check-in
```

Test from the outside in. **The first link that fails is the problem**; everything after it is a consequence.

1. **Power.** Is there a power cut, or was there one recently? Is the phone charging? On battery, the realme's ColorOS puts Termux to sleep, so check-ins stop until power returns. That recovers by itself: nothing to fix.
2. **Is the phone on the tailnet?** `tailscale status` on the PC. `offline` → the phone's Tailscale isn't connected: look at the phone (screen alive? on Wi-Fi? Tailscale app says Connected?). `active` or `-` → go on.
   - `tailscale ping node-<x>` is a hint, not proof: it can time out on Android, especially via a relay (`relay "bom"`), while real traffic works. **Test what you care about, which is SSH.**
   - Just after a reboot, wait a minute or two before concluding anything; Tailscale needs time to reconnect.
3. **Is Termux alive?** `ssh node-<x>`. If SSH is **refused** while the phone is on the tailnet, nothing is listening, so Termux was killed (sshd, cron and the heartbeat all run inside it).
4. **Before you fix anything, capture the evidence.** A reboot wipes it.
   - Screenshot the notification shade, especially any battery or "abnormal power consumption" message. **Don't tap "Optimise"/"Restrict"/"Stop"** on it: that tells the OS to restrict Termux permanently.
   - Check Recents: are Termux and Tailscale still locked?
   - **Save Android's kill log (USB + ADB, from the PC).** It records which process stopped Termux and why, and a reboot erases it. Save it outside the repo (it's a raw device log):
     `adb logcat -b all -d > $HOME\Desktop\<node>-kill-<date>.txt`
     Then look for the cause: `Select-String -Path $HOME\Desktop\<node>-kill-<date>.txt -Pattern 'com.termux' | Select-String -Pattern 'kill|died|Force stopping|lmk'`
5. **Fix:** reboot the phone (power button → Restart). Termux:Boot runs `start-node.sh`, which restarts sshd, cron and the heartbeat properly. Opening the Termux app also works, but then the heartbeat is tied to that window.
6. **Verify:** `ssh node-<x> "tail -3 ~/heartbeat.csv"` shows a `BOOT` line and fresh lines a minute apart. healthchecks.io turns green within 5 minutes.
7. **Find when it died:** `ssh node-<x> "grep -B 3 BOOT ~/heartbeat.csv | tail -4"`. The last normal line before `BOOT` is the moment Termux stopped. Its columns (plug state, temperature, internet, wake lock) rule causes in or out. Write it in PROGRESS.md so patterns show up.

If Termux **is** alive but the check is still down: `ssh node-<x> 'crontab -l'` (is `node-health.sh` scheduled?), then send a check-in by hand and read the reply: `. ~/bin/alert.sh; curl -sS "https://hc-ping.com/$HC_PING_KEY/<node>-alive"`. `OK` means the phone side works and the problem is on healthchecks.io (check settings, integrations).

## Restarting things

```sh
ssh node-itel '~/bin/restart-ente.sh'            # supervisor + versitygw + museum (Postgres stays up)
ssh node-itel 'pg_ctl -D $PREFIX/var/lib/postgresql restart -m fast'   # Postgres; restart Ente after it
```
- **Rebooting a node:** Termux can't do it. Hold the power button → Restart, or `adb reboot` over USB. Everything comes back by itself in ~1 minute.
- **Don't** put `pkill -f <pattern>` inside an `ssh '...'` one-liner: the pattern matches the SSH session itself and kills it. Use `restart-ente.sh`.

## Updating

- **museum (Ente server):**
  1. Run `ssh node-itel 'cd ~/src/ente && git pull'`, then `ssh node-itel ~/bin/build-museum.sh`. Wait about 5 minutes; this re-applies the metrics patch.
  2. Run a backup first (`backup-ente.sh`), then `restart-ente.sh`. Database migrations run automatically at museum start.
  3. Check `/ping` and open the app.
- **versitygw:**
  1. Run `git fetch --tags` in `~/src/versitygw` and check out the new tag.
  2. Rebuild with the command in PROGRESS.md (Phase 1 step 3), then run `restart-ente.sh`.
- **Termux packages:** `pkg upgrade`. A Postgres **major** upgrade (e.g. 18 → 19) needs a dump and restore. Don't upgrade it casually: take a backup first and follow BACKUP.md's restore steps into the new version.
- **Tailscale:** not auto-updated (sideloaded APK). Download the new APK from pkgs.tailscale.com, check its SHA-256, then `adb install -r`.

## Ente accounts and quotas

- **New sign-up codes:**
  1. Run `ssh node-itel '~/bin/add-ente-users.sh <email>…'`, run **by the owner**: emails must not appear in shared logs.
  2. Remove the codes again after sign-up.
- **Storage limit:** fixed per user (decision D9). Never use "unlimited": the disk is shared with Postgres.
- **Deleted photos** are erased from storage **45 days** after the trash is emptied (Ente's built-in safety delay).

## Adding a node

Follow PROGRESS.md Phase 0 + Phase 1 steps 1–2 for the new phone:
1. Termux, Termux:API and Termux:Boot.
2. The OEM keep-alive settings for its brand:
   - **Transsion:** Hiber off.
   - **realme/OPPO:** Battery usage switches + **lock in Recents**.
   - **Xiaomi/MIUI:** Autostart + No restrictions + lock in Recents.
3. Tailscale with Always-on VPN.
4. SSH with the PC key.
5. Copy `alert.sh`, `node-health.sh` and `alert.env`, write `node-name`, and add the `*/5` crontab line.
6. In healthchecks.io, set the new `<node>-alive` check to period 5 min, grace 10 min.
