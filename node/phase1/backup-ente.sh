#!/data/data/com.termux/files/usr/bin/bash
# Nightly Ente backup (runs on the itel from crond; safe to run by hand: ~/bin/backup-ente.sh).
# Bundles: pg_dump of the Ente database + ~/.config/personal-cloud (server secrets and config,
#          minus the backup key itself). The photo FILES are not included (they live in versitygw;
#          Google Photos stays their second copy for now, DECISIONS.md D5).
# Encrypts with age to the PUBLIC key in backup-recipient.txt. The private key exists only in
# Bitwarden, so neither this phone nor the destinations can read the backups.
# Sends to: (1) the realme over Tailscale (ssh key that can only run receive-backup.sh there),
#           (2) Google Drive via rclone remote "gdrive:" (folder personal-cloud-backups).
# Keeps: last 14 nightly + the 1st of each month for ~13 months. Result: ~/cloud/log/backup.log
set -uo pipefail
# crond starts jobs with a bare environment: set Termux's paths explicitly.
export PREFIX="${PREFIX:-/data/data/com.termux/files/usr}" HOME="${HOME:-/data/data/com.termux/files/home}"
export PATH="$PREFIX/bin:$PATH" TMPDIR="$PREFIX/tmp"
CFG="$HOME/.config/personal-cloud"
LOG="$HOME/cloud/log/backup.log"
OUT="$HOME/cloud/backups"           # local staging; only the last 3 are kept
REMOTE_DIR="gdrive:personal-cloud-backups"
REALME=node-realme
mkdir -p "$OUT" "$(dirname "$LOG")"
log() { echo "$(date +%Y-%m-%dT%H:%M:%S%z) $*" >> "$LOG"; }
. "$CFG/db.env"

name="ente-$(date +%Y%m%d-%H%M).tar.age"
work=$(mktemp -d "$PREFIX/tmp/backup.XXXXXX"); trap 'rm -rf "$work"' EXIT
# 1. Dump (custom format = compressed, restorable with pg_restore). Over the private socket, no password.
if ! pg_dump -d "$DB_NAME" -Fc -Z 6 -f "$work/ente_db.dump"; then log "FAIL pg_dump"; exit 1; fi
# 2. Config: everything in CFG except the backup key files, lock files and debug switches.
mkdir "$work/config"
for f in "$CFG"/*.env "$CFG"/*.yaml; do cp "$f" "$work/config/"; done
git -C "$HOME/src/ente" log -1 --format='museum commit %H %cs' > "$work/config/VERSIONS.txt"
~/bin/versitygw --version 2>/dev/null | head -1 >> "$work/config/VERSIONS.txt"
postgres --version >> "$work/config/VERSIONS.txt"
# 3. Encrypt.
umask 077
if ! tar -C "$work" -cf - ente_db.dump config | age -R "$CFG/backup-recipient.txt" > "$OUT/$name"; then
  log "FAIL encrypt"; rm -f "$OUT/$name"; exit 1
fi
size=$(stat -c %s "$OUT/$name")
ls -1t "$OUT"/ente-*.tar.age | tail -n +4 | xargs -r rm -f      # keep 3 local copies

# 4. Ship. Each destination is independent: one failing doesn't stop the other.
status=0
if ssh -o BatchMode=yes -o ConnectTimeout=20 -i "$HOME/.ssh/id_backup" "$REALME" "$name" < "$OUT/$name"; then
  realme=ok
else realme=FAIL; status=1; fi
if rclone copyto -q "$OUT/$name" "$REMOTE_DIR/$name" \
   && rclone delete -q --min-age 14d --exclude 'ente-??????01-*' "$REMOTE_DIR" \
   && rclone delete -q --min-age 400d "$REMOTE_DIR"; then
  drive=ok
else drive=FAIL; status=1; fi
log "$name $size bytes realme=$realme drive=$drive"

# Report to healthchecks.io (check "<node>-backup", expected daily): a failure alerts right away,
# and a night with no report at all alerts after the grace period.
. "$HOME/bin/alert.sh"
if [ $status = 0 ]; then hc_ping "$NODE_NAME-backup"
else hc_ping "$NODE_NAME-backup" fail; notify backup 4 "Nightly backup: realme=$realme drive=$drive. See ~/cloud/log/backup.log"; fi
exit $status
