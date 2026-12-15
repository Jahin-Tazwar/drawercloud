# Backup and restore

## What is backed up, and where

| Data | Copies | Notes |
|---|---|---|
| **Ente database** (Postgres `ente_db`: accounts, albums, **the encrypted keys for every photo**) | itel (live) + nightly encrypted copy on the **realme** + on **Google Drive** | Losing it makes every photo undecryptable, even if the photo files survive. |
| **Server config + secrets** (`~/.config/personal-cloud/*.env`, `museum.yaml`) | Inside every nightly backup + `ente.env` values in **Bitwarden** | Needed to bring museum back with the same keys. |
| **Photo files** (encrypted objects in versitygw, `~/cloud/s3/b2-eu-cen/` on the itel) | **Only on the itel**. Google Photos / Takeout is still the second copy (DECISIONS.md D5). | Mirroring onto the realme is a later phase. |
| **Backup decryption key** (age private key) | **Only in Bitwarden** ("Personal Cloud – backup key") | Without it, no backup can be opened. The itel holds only the public half. |

## The nightly job

- `~/bin/backup-ente.sh` on the itel, run by `crond` at **03:30** (crond is started by `~/.termux/boot/start-node.sh`).
  - It runs `pg_dump`, then `tar`s the dump with the config, encrypts it with `age -R ~/.config/personal-cloud/backup-recipient.txt`, and ships it.
  - **To the realme:** `ssh -i ~/.ssh/id_backup node-realme <name>`. That key can only run `~/bin/receive-backup.sh` there, which stores the file in `~/backups/ente/`.
  - **To Google Drive:** `rclone copyto … gdrive:personal-cloud-backups/` (scope `drive.file`, so rclone sees only its own files).
- **Retention:** 14 nightly copies plus every 1st-of-month copy for ~400 days, on both destinations. The itel keeps its last 3.
- **Result log:** `~/cloud/log/backup.log`, one line per run, e.g. `ente-20261207-1605.tar.age 298683 bytes realme=ok drive=ok`.
- **Check from the PC:** `ssh node-itel tail -3 ~/cloud/log/backup.log`

## Restore drill (do this every few months, and before trusting a change)

Restores into a **throwaway** database; the live one is not touched. The steps below assume the private key has been pasted from Bitwarden into a file `key.txt` in a private temp directory, deleted again afterwards.

```sh
B=$(ls -1t ~/cloud/backups/ente-*.tar.age | head -1)     # or a file from the realme / Drive
T=$(mktemp -d); age -d -i key.txt "$B" | tar -C "$T" -xf -
createdb ente_restore_test
pg_restore -d ente_restore_test --no-owner "$T/ente_db.dump"
psql -d ente_restore_test -tAc "select count(*) from files"   # should match the live count
dropdb ente_restore_test; rm -rf "$T" key.txt
```

The first drill, on 2026-12-07, passed: 7 files and 14 object keys restored.

## Full disaster recovery: the itel is dead

1. Set up a new node: Termux + Tailscale + the Phase 0/1 scripts in `node/` (see PROGRESS.md).
2. Install Postgres and run `setup-postgres.sh` (empty database).
3. Get the newest backup from the realme (`~/backups/ente/`) or Google Drive, then decrypt it with the Bitwarden key.
4. Copy the backed-up `config/*.env` and `museum-users.yaml` into `~/.config/personal-cloud/`. This keeps the **same** museum keys and passwords.
5. `pg_restore -d ente_db --no-owner ente_db.dump` into the empty database.
6. Build versitygw and museum (`build-museum.sh`), then run `setup-ente.sh` and `run-ente.sh`.
7. **Photo files:** while the itel holds the only copy, a dead itel means the files must be re-uploaded from the phones / Google Takeout. The restored database lets the apps and accounts continue.

## Known issues

- **Google Drive uses our own OAuth client** (resolved 2026-12-07).
  - It's the Google Cloud project `personal-cloud-backup`. The client ID and secret are in Bitwarden ("Personal Cloud – rclone Google client").
  - The app is **published (In production)**, so tokens don't expire after 7 days. **But** a sign-in made while the app was still in Testing keeps its 7-day expiry: the 2026-12-07 sign-in failed on 2026-12-15 with `invalid_grant`. Re-signed in on 2026-12-15 (after publishing); if Drive still works after 2026-12-22, that was the cause. Scope is `drive.file` only. Branding uses https://jahin-tazwar.github.io/drawercloud/ (home + privacy.html).
  - If Drive ever fails with an auth error: `ssh -t -L 53682:127.0.0.1:53682 node-itel`, then `rclone config reconnect gdrive:` and open the printed link on the PC.
  - **Leftover:** an older `personal-cloud-backups` folder in Drive holds one test backup made with rclone's old shared client. The new client can't see it (`drive.file`), so retention won't prune it. Delete it by hand in the Drive website if you like.
- **Failed backups alert** (since 2026-12-07).
  - `backup-ente.sh` reports each run to healthchecks.io check `itel-backup` (cron `30 3 * * *` Asia/Dhaka, grace 1 h). A failure, or no report by 04:30, pushes an ntfy alert to the owner's phone.
  - Any destination failing also sends a direct ntfy message naming which one. See PROGRESS.md "Monitoring".
