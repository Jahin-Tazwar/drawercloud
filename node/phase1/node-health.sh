#!/data/data/com.termux/files/usr/bin/bash
# Every 5 minutes from crond on each node:  */5 * * * * $HOME/bin/node-health.sh
# 1. Checks in with healthchecks.io as "<node>-alive". If check-ins stop (phone off, crashed,
#    Termux killed, internet down), healthchecks.io alerts the owner via ntfy.
# 2. Checks for local problems and pushes an ntfy alert (max once per 6 h each), plus an
#    "OK again" message when a problem clears.
. "$HOME/bin/alert.sh"
problems=0
problem() { problems=$((problems+1)); notify "$1" "$2" "$3"; }

# Heartbeat logger still writing? (it logs every ~62 s)
hb="$HOME/heartbeat.csv"
if [ -f "$hb" ] && [ $(( $(date +%s) - $(stat -c %Y "$hb") )) -gt 300 ]; then
  problem heartbeat 4 "Heartbeat log hasn't been written for over 5 minutes: the heartbeat loop died."
else resolved heartbeat "Heartbeat log is being written again."; fi

# Disk: alert below 5 GB free in Termux's storage (the Ente DB + photos live here).
free_gb=$(df -k "$HOME" | awk 'NR==2 {print int($4/1048576)}')
if [ "${free_gb:-99}" -lt 5 ]; then
  problem disk 4 "Only ${free_gb} GB free. A full disk can corrupt the Ente database - stop uploads and free space."
else resolved disk "Disk space OK again (${free_gb} GB free)."; fi

# Battery temperature and charging (from the last heartbeat line: time,pct,temp,plugged,net,wl).
last=$(tail -1 "$hb" 2>/dev/null)
temp=$(echo "$last" | cut -d, -f3); plugged=$(echo "$last" | cut -d, -f4); pct=$(echo "$last" | cut -d, -f2)
if [ -n "$temp" ] && awk "BEGIN{exit !($temp >= 45)}"; then
  problem heat 4 "Battery at ${temp} C. Check ventilation; sustained heat swells batteries."
else resolved heat "Temperature back to normal (${temp} C)."; fi
if [ "$plugged" = '"UNPLUGGED"' ]; then
  problem power 4 "Running on battery (${pct}%). Check the charger/cable - the phone will die when it runs flat."
else resolved power "Charger power is back."; fi

# Ente services (only on the node that runs them).
if [ -f "$HOME/.config/personal-cloud/museum.yaml" ]; then
  ip=$(awk '/^    host:/{print $2; exit}' "$HOME/.config/personal-cloud/museum.yaml")
  if ! curl -s -m 10 "http://$ip:8080/ping" | grep -q pong; then
    problem museum 5 "Ente server (museum) is not answering. Photos can't back up."
  else resolved museum "Ente server is answering again."; fi
  if ! pg_isready -q -h 127.0.0.1; then
    problem postgres 5 "The Ente database (Postgres) is down."
  else resolved postgres "The Ente database is up again."; fi
  code=$(curl -s -m 10 -o /dev/null -w '%{http_code}' "http://127.0.0.1:3200/")
  if [ "$code" = 000 ]; then
    problem s3 5 "Photo storage (versitygw) is not answering. Photos can't back up."
  else resolved s3 "Photo storage is answering again."; fi
fi

# Alive check-in. Sent even when there are local problems: those already alerted above, and
# "alive" should mean "the phone and its internet work".
hc_ping "$NODE_NAME-alive"
exit 0
