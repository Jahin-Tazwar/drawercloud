#!/data/data/com.termux/files/usr/bin/bash
# Runs on the realme. The itel's backup SSH key is locked to this script in ~/.ssh/authorized_keys:
#   restrict,command="/data/data/com.termux/files/home/bin/receive-backup.sh" ssh-ed25519 ... itel-backup
# so that key can do nothing except hand over one backup file. The file name arrives as the
# "command" the itel asked for ($SSH_ORIGINAL_COMMAND) and must look like ente-YYYYMMDD-HHMM.tar.age.
# Keeps: last 14 days + the 1st of each month for ~13 months.
set -euo pipefail
DIR="$HOME/backups/ente"
mkdir -p "$DIR"; chmod 700 "$HOME/backups" "$DIR"
name="${SSH_ORIGINAL_COMMAND:-}"
[[ "$name" =~ ^ente-[0-9]{8}-[0-9]{4}\.tar\.age$ ]] || { echo "refused: bad name" >&2; exit 2; }
umask 077
cat > "$DIR/.$name.part"
[ -s "$DIR/.$name.part" ] || { rm -f "$DIR/.$name.part"; echo "refused: empty" >&2; exit 3; }
mv "$DIR/.$name.part" "$DIR/$name"
# Prune: older than 14 days unless it's a 1st-of-month copy; those go after ~400 days.
find "$DIR" -maxdepth 1 -name 'ente-*.tar.age' -mtime +14 ! -name 'ente-??????01-*' -delete
find "$DIR" -maxdepth 1 -name 'ente-*.tar.age' -mtime +400 -delete
echo "stored $name ($(stat -c %s "$DIR/$name") bytes)"
