#!/data/data/com.termux/files/usr/bin/sh
# Run by Termux:Boot at phone startup (installed at ~/.termux/boot/start-node.sh).
# Named "start-node" (not "...heartbeat...") so pgrep below doesn't match this script itself.
termux-wake-lock
echo "$(date +%Y-%m-%dT%H:%M:%S%z),BOOT" >> "$HOME/heartbeat.csv"
# SSH server (port 8022, key-only, tailnet-only; see node/phase1/sshd-personal-cloud.conf).
# sshd puts itself in the background, so the script carries on to the heartbeat.
pgrep -x sshd >/dev/null || sshd

# Postgres (Ente's database; set up by node/phase1/setup-postgres.sh). Only if it has been set up.
PGDATA="$PREFIX/var/lib/postgresql"
if [ -e "$PGDATA/PG_VERSION" ] && ! pg_ctl -D "$PGDATA" status >/dev/null 2>&1; then
  # After a power cut the lock file postmaster.pid survives. If its PID now belongs to some other
  # program, Postgres would refuse to start, so drop the lock only when that PID isn't a postgres.
  if [ -f "$PGDATA/postmaster.pid" ]; then
    oldpid=$(head -1 "$PGDATA/postmaster.pid")
    [ "$(cat /proc/$oldpid/comm 2>/dev/null)" = postgres ] || rm -f "$PGDATA/postmaster.pid"
  fi
  pg_ctl -D "$PGDATA" -l "$PGDATA/startup.log" start >/dev/null 2>&1
fi

# Scheduler for nightly jobs (crontab: ~/bin/backup-ente.sh at 03:30 on the itel). Harmless where
# the crontab is empty.
command -v crond >/dev/null && { pgrep -x crond >/dev/null || crond; }

# Ente (versitygw + museum), on nodes where it's installed. run-ente.sh waits for Tailscale and
# Postgres by itself and supervises both services, so start it in the background and move on.
[ -x "$HOME/bin/run-ente.sh" ] && { setsid "$HOME/bin/run-ente.sh" </dev/null >/dev/null 2>&1 & }
# exec (not nohup &): this boot task *becomes* the heartbeat, so Termux tracks it as a
# running task. With a task running, `termux-wake-unlock` no longer stops TermuxService
# (it stops itself only when no sessions/tasks exist), so the heartbeat's wake-lock repair
# doesn't tear the service down every minute.
pgrep -f bin/heartbeat.sh >/dev/null || exec "$HOME/bin/heartbeat.sh" >/dev/null 2>&1
