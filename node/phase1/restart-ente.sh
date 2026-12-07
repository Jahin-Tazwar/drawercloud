#!/data/data/com.termux/files/usr/bin/bash
# Stop and restart Ente's services (supervisor run-ente.sh, versitygw, museum) on this node.
# Use after changing run-ente.sh or museum.yaml:  ssh node-itel '~/bin/restart-ente.sh'
# Stops processes by PID found via their exact command lines, so it never matches itself or the ssh session.
pids() { ps -A -o pid=,args= | awk -v re="$1" '$0 ~ re {print $1}'; }
for p in $(pids "^ *[0-9]+ [^ ]*bash /data/data/com.termux/files/home/bin/run-ente[.]sh$"); do kill "$p"; done   # supervisor first, so it can't restart the others
for p in $(pids "^ *[0-9]+ /data/data/com.termux/files/home/bin/versitygw "); do kill "$p"; done
for p in $(pids "^ *[0-9]+ [.]/museum$"); do kill "$p"; done
sleep 3
setsid "$HOME/bin/run-ente.sh" </dev/null >/dev/null 2>&1 &
ip=$(awk '/^    host:/{print $2; exit}' "$HOME/.config/personal-cloud/museum.yaml")
for i in $(seq 1 30); do sleep 2; curl -s -m 3 "http://$ip:8080/ping" | grep -q pong && break; done
ps -A -o pid=,args= | grep -E "bin/run-ente\.sh|bin/versitygw |\./museum" | grep -v grep | cut -c1-100
curl -s -m 3 "http://$ip:8080/ping" | grep -q pong && echo "museum up" || echo "museum NOT answering - see ~/cloud/log/museum.log"
