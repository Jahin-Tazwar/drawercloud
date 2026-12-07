#!/data/data/com.termux/files/usr/bin/bash
# Give each email a fixed 6-digit Ente sign-up code (this server has no email server, and museum
# never logs the code). Run on the node:  ~/bin/add-ente-users.sh first@example.com second@example.com
# Codes go into ~/.config/personal-cloud/museum-users.yaml (mode 600), then museum is restarted.
# Remove the codes again once the accounts exist (see PROGRESS.md).
set -euo pipefail
[ $# -ge 1 ] || { echo "usage: $0 email [email ...]"; exit 1; }
CFG="$HOME/.config/personal-cloud"
USERS="$CFG/museum-users.yaml"
if grep -q "@" "$USERS" 2>/dev/null; then
  echo "museum-users.yaml already lists emails - not overwriting it:"; cat "$USERS"; exit 1
fi
code() { od -An -N4 -tu4 /dev/urandom | tr -d ' \n' | tail -c 6; }   # 6 random digits
umask 077
{
  echo "internal:"
  echo "    # Fixed sign-up codes (no email server). Remove after the accounts exist."
  echo "    hardcoded-ott:"
  echo "        emails:"
} > "$USERS.new"
out=""
for e in "$@"; do
  c=$(code); while [ ${#c} -lt 6 ]; do c="0$c"; done
  echo "            - \"$e,$c\"" >> "$USERS.new"
  out="$out\n  $e  ->  $c"
done
mv "$USERS.new" "$USERS"
~/bin/setup-ente.sh >/dev/null

# Restart museum; run-ente.sh notices it exited and starts it again 10 s later.
# (Match the command line: on Termux `pkill -x museum` finds nothing, the process shows as ./museum.)
pkill -f '^\./museum$' || { echo "could not find museum to restart - check: pgrep -a museum"; exit 1; }
sleep 12   # run-ente.sh waits 10 s before starting it again
for i in $(seq 1 30); do sleep 2; curl -s -m 3 "http://$(awk '/^    host:/{print $2; exit}' "$CFG/museum.yaml"):8080/ping" | grep -q pong && break; done
echo "museum restarted: $(tail -c 200 "$HOME/cloud/log/museum.log" | grep -c 'lift-off') lift-off line(s) at the end of its log"
printf "Sign-up codes:$out\n"
