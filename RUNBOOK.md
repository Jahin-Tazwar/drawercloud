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
| **`<node>-alive` is DOWN** (from healthchecks.io) | The node hasn't checked in for 15 min. | 1. Is the phone on and charging? Is the house Wi-Fi up? 2. `tailscale ping node-<x>` from the PC. 3. Does it answer but SSH refuses? Then Termux was killed: open Termux on the phone (this restarts it); if the boot task doesn't come back, reboot the phone. 4. realme: check Termux and Tailscale are still **locked in Recents**. |
| **`itel-backup` is DOWN / failed** | The nightly backup failed or didn't run. | `ssh node-itel tail -5 ~/cloud/log/backup.log` shows which part failed. `realme=FAIL`: is the realme up? `drive=FAIL`: Google auth (see BACKUP.md "Known issues"). Fix it, then run `ssh node-itel ~/bin/backup-ente.sh` by hand. |
| **Ente server (museum) is not answering** | Photo backup is down. | `ssh node-itel 'tail -30 ~/cloud/log/museum.log'`, then `ssh node-itel ~/bin/restart-ente.sh`. |
| **Photo storage (versitygw) is not answering** | Uploads fail. | `ssh node-itel 'tail ~/cloud/log/versitygw.log ~/cloud/log/versitygw-access.log'`, then `restart-ente.sh`. |
| **The Ente database (Postgres) is down** | Everything Ente is down. | `ssh node-itel 'tail -30 $PREFIX/var/lib/postgresql/log/postgresql-*.log'`. Start it: `pg_ctl -D $PREFIX/var/lib/postgresql -l $PREFIX/var/lib/postgresql/startup.log start`. **Never delete files in the data directory.** |
| **Heartbeat log hasn't been written** | The heartbeat loop died (Termux partly killed). | Reboot the phone; that restarts the boot task cleanly. |
| **Only N GB free** | Disk filling up. | Stop adding photos. Check `du -sh ~/cloud/* $PREFIX/var/lib/postgresql`. A full disk can corrupt Postgres. |
| **Battery at ≥ 45 °C** | Too hot. | Improve airflow, remove the case, move it out of the sun. Sustained heat swells batteries. |
| **Running on battery** | Charger or cable problem / power cut. | Fix power. The itel can't hold a wake lock on battery, so it will go silent soon. |

A lasting problem alerts at most once every 6 hours. When it clears you get an "OK again" message.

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
