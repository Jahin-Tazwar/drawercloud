#!/data/data/com.termux/files/usr/bin/bash
# Start and supervise Ente's services on this node: versitygw (S3, port 3200) and museum (API, 8080).
# Started in the background by ~/.termux/boot/start-node.sh; safe to run by hand (exits if already running).
# Both listen only on the Tailscale address (+ versitygw also on 127.0.0.1), never on home Wi-Fi.
# Logs: ~/cloud/log/{versitygw,museum,run-ente}.log
CFG="$HOME/.config/personal-cloud"
LOGDIR="$HOME/cloud/log"; mkdir -p "$LOGDIR"
exec >>"$LOGDIR/run-ente.log" 2>&1
log() { echo "$(date +%Y-%m-%dT%H:%M:%S%z) $*"; }

# Only one supervisor at a time.
exec 9>"$CFG/.run-ente.lock"
flock -n 9 || { log "already running"; exit 0; }

# Wait for Tailscale's address (it may come up after Termux:Boot runs).
for i in $(seq 1 60); do
  TS_IP=$(ifconfig 2>/dev/null | awk '/inet 100\./ {print $2; exit}')
  [ -n "$TS_IP" ] && break
  sleep 10
done
[ -n "$TS_IP" ] || { log "no Tailscale address after 10 min - giving up"; exit 1; }
# museum.yaml carries the address too; refresh it if Tailscale ever hands out a different one.
grep -q "host: $TS_IP" "$CFG/museum.yaml" || { log "Tailscale IP is $TS_IP, regenerating museum.yaml"; ~/bin/setup-ente.sh; }

# Wait for Postgres (started by start-node.sh just before us).
for i in $(seq 1 30); do pg_isready -q -h 127.0.0.1 && break; sleep 5; done

# Keep log files from growing without bound: rotate a log once it passes 20 MB (keeps one old copy).
rotate() { [ -f "$1" ] && [ "$(stat -c %s "$1")" -gt 20000000 ] && mv -f "$1" "$1.1"; }

supervise() { # name, then the command
  local name=$1; shift
  while true; do
    rotate "$LOGDIR/$name.log"
    log "starting $name"
    "$@" >>"$LOGDIR/$name.log" 2>&1
    log "$name exited with code $? - restarting in 10 s"
    sleep 10
  done
}

. "$CFG/s3.env"
export ROOT_ACCESS_KEY="$S3_KEY" ROOT_SECRET_KEY="$S3_SECRET"
# --fsync: an upload is only acknowledged once it is on flash, so a power cut can't lose
#          a photo the app already thinks is backed up.
# Access log: one line per S3 request (status code + error), for diagnosing failed uploads.
# Extra detail: `touch ~/.config/personal-cloud/debug-versitygw` and restart run-ente.sh; rm it after.
[ -e "$CFG/debug-versitygw" ] && export VGW_DEBUG=true
supervise versitygw ~/bin/versitygw --port "127.0.0.1:3200" --port "$TS_IP:3200" --region us-east-1 --quiet \
  --access-log "$LOGDIR/versitygw-access.log" \
  posix --fsync --disableotmp "$HOME/cloud/s3" &
# --disableotmp: Android's SELinux policy forbids linking an O_TMPFILE into place (every PutObject
#   failed with "link tmpfile ... permission denied" -> 403 AccessDenied). With this flag versitygw
#   writes a named temp file and renames it, which is still atomic.

# Create museum's bucket once (an S3 call signed with the root key; the bucket is a directory under ~/cloud/s3).
sleep 5
curl -s -o /dev/null -w '%{http_code}' --aws-sigv4 "aws:amz:us-east-1:s3" --user "$S3_KEY:$S3_SECRET" \
  -I "http://127.0.0.1:3200/b2-eu-cen" | grep -q 200 \
  || { log "creating bucket b2-eu-cen"; curl -s --aws-sigv4 "aws:amz:us-east-1:s3" --user "$S3_KEY:$S3_SECRET" \
       -X PUT "http://127.0.0.1:3200/b2-eu-cen"; }
# CORS rule on the bucket: the Ente desktop/web apps upload from a browser engine, which first sends
# an OPTIONS "preflight"; without this rule every desktop upload fails (403 AccessForbidden). Idempotent.
~/bin/set-cors.sh || log "set-cors.sh failed"
unset ROOT_ACCESS_KEY ROOT_SECRET_KEY S3_KEY S3_SECRET

cd "$HOME/src/ente/server"    # museum loads migrations/ and templates from its working directory
supervise museum ./museum &
wait
