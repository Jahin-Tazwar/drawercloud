#!/data/data/com.termux/files/usr/bin/bash
# Alert helpers shared by node scripts. Source it:  . ~/bin/alert.sh
# Config: ~/.config/personal-cloud/alert.env (mode 600)
#   NTFY_URL=https://ntfy.sh/<private random topic>   push notifications to the owner's phone
#   HC_PING_KEY=<healthchecks.io project ping key>    "I'm alive" / job result check-ins
# Alerts travel through public servers (ntfy.sh, healthchecks.io): never put secrets or personal
# data in a message. Node name + what failed is enough.
export PREFIX="${PREFIX:-/data/data/com.termux/files/usr}" HOME="${HOME:-/data/data/com.termux/files/home}"
export PATH="$PREFIX/bin:$PATH"
ALERT_ENV="$HOME/.config/personal-cloud/alert.env"
[ -f "$ALERT_ENV" ] && . "$ALERT_ENV"
NODE_NAME="${NODE_NAME:-$(cat "$HOME/.config/personal-cloud/node-name" 2>/dev/null || echo node)}"
ALERT_STATE="$HOME/.cache/alerts"; mkdir -p "$ALERT_STATE"

# notify <key> <priority 1-5> <message> - push via ntfy, at most once per 6 h per key
# (so a lasting problem doesn't buzz every 5 minutes). Use a new key for a new problem.
notify() {
  local key=$1 prio=$2 msg=$3 stamp="$ALERT_STATE/$1"
  [ -n "${NTFY_URL:-}" ] || return 0
  if [ -f "$stamp" ] && [ $(( $(date +%s) - $(stat -c %Y "$stamp") )) -lt 21600 ]; then return 0; fi
  curl -s -m 15 --retry 2 -H "Title: drawercloud: $NODE_NAME" -H "Priority: $prio" -H "Tags: warning" \
       -d "$msg" "$NTFY_URL" >/dev/null && touch "$stamp"
}
# resolved <key> <message> - if <key> had alerted, say it's fixed (once) and reset it.
resolved() {
  local stamp="$ALERT_STATE/$1"
  [ -f "$stamp" ] || return 0
  rm -f "$stamp"
  [ -n "${NTFY_URL:-}" ] && curl -s -m 15 -H "Title: drawercloud: $NODE_NAME" -H "Tags: white_check_mark" \
       -d "$2" "$NTFY_URL" >/dev/null
  return 0
}
# hc_ping <slug> [fail] - check in with healthchecks.io; the check is created on first ping.
hc_ping() {
  [ -n "${HC_PING_KEY:-}" ] || return 0
  curl -fsS -m 15 --retry 3 -o /dev/null "https://hc-ping.com/$HC_PING_KEY/$1${2:+/$2}?create=1" || true
}
