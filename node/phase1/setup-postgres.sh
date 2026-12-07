#!/data/data/com.termux/files/usr/bin/bash
# One-time Postgres setup for Ente on a Termux node. Safe to re-run: it never touches an
# existing data directory, and never replaces an existing password file.
#   - data dir:   $PREFIX/var/lib/postgresql
#   - listens:    127.0.0.1:5432 only (plus Termux's private unix socket)
#   - auth:       unix socket = trust (only Termux's own uid can reach the socket file),
#                 TCP = scram-sha-256 password (every Android app can reach 127.0.0.1)
#   - secrets:    ~/.config/personal-cloud/db.env (mode 600), generated here, never leaves the phone
set -euo pipefail
PGDATA="$PREFIX/var/lib/postgresql"
SECRETS="$HOME/.config/personal-cloud"
DB=ente_db
DBUSER=pguser

if [ -e "$PGDATA/PG_VERSION" ]; then
  echo "data dir already initialised at $PGDATA - leaving it alone"
else
  mkdir -p "$PGDATA"
  # --auth-local=trust: socket logins for Termux's own user; --auth-host=scram-sha-256: TCP needs a password
  initdb -D "$PGDATA" --auth-local=trust --auth-host=scram-sha-256 --encoding=UTF8 --locale=C >/dev/null
  # Low-RAM tuning (itel: ~2 GB free; whole Ente stack should stay < 1 GB).
  # max_connections 30: two museums (build-museum.sh caps each at 9) + psql/backups. An existing
  # node is raised with: psql -d ente_db -c "ALTER SYSTEM SET max_connections = 30" + Postgres restart.
  # Durability settings (fsync, synchronous_commit, full_page_writes) stay at their safe defaults:
  # this database holds the photo encryption keys.
  cat >> "$PGDATA/postgresql.conf" <<'EOF'

# --- personal-cloud (setup-postgres.sh) ---
listen_addresses = '127.0.0.1'
port = 5432
max_connections = 30
shared_buffers = 64MB
work_mem = 4MB
maintenance_work_mem = 32MB
effective_cache_size = 256MB
max_wal_size = 256MB
min_wal_size = 64MB
logging_collector = on
log_directory = 'log'
log_rotation_age = 1d
log_rotation_size = 10MB
log_truncate_on_rotation = on
log_filename = 'postgresql-%a.log'
EOF
  echo "initialised $PGDATA"
fi

mkdir -p "$SECRETS"; chmod 700 "$SECRETS"
if [ ! -s "$SECRETS/db.env" ]; then
  pw=$(head -c 32 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 32)
  printf 'DB_NAME=%s\nDB_USER=%s\nDB_PASSWORD=%s\n' "$DB" "$DBUSER" "$pw" > "$SECRETS/db.env"
  chmod 600 "$SECRETS/db.env"
  echo "generated $SECRETS/db.env"
fi
. "$SECRETS/db.env"

pg_ctl -D "$PGDATA" status >/dev/null 2>&1 || pg_ctl -D "$PGDATA" -l "$PGDATA/startup.log" -w start >/dev/null
# Create role + database if missing (connects over the private socket, so no password needed here).
psql -d postgres -v ON_ERROR_STOP=1 -q <<EOF
DO \$\$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = '$DB_USER') THEN
    CREATE ROLE $DB_USER LOGIN PASSWORD '$DB_PASSWORD';
  END IF;
END \$\$;
EOF
psql -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname = '$DB_NAME'" | grep -q 1 \
  || psql -d postgres -q -c "CREATE DATABASE $DB_NAME OWNER $DB_USER"
echo "postgres ready: db=$DB_NAME user=$DB_USER on 127.0.0.1:5432"
