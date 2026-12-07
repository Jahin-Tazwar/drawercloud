#!/usr/bin/env bash
# Summarise the Phase 0 uptime test from the PC, over SSH (Tailscale). Read-only.
# Usage: node/phase0/check-uptime.sh [log file on the phone, default heartbeat.csv] [host ...]
#   e.g. node/phase0/check-uptime.sh                      -> both nodes, current run
#        node/phase0/check-uptime.sh heartbeat-run3.csv node-itel
# A gap is two heartbeat lines more than 180 s apart (normal spacing is ~62 s):
# the phone slept, Termux was frozen/killed, or the phone was off.
log=${1:-heartbeat.csv}; shift || true
hosts=${*:-node-itel node-realme}
for h in $hosts; do
  echo "== $h ($log)"
  ssh -o ConnectTimeout=10 "$h" "cat ~/$log" | tr -d '\r' | gawk -F, '
    function t(s,  d) { d = s; gsub(/[-T:]/, " ", d); return mktime(substr(d, 1, 19)) }
    /^START/ { print "  started  " $2; next }
    $2 == "BOOT" { boots++; print "  BOOT     " $1; prev = 0; next }
    {
      now = t($1); n++
      if (n == 1) first = $1
      last = $1
      if (prev && now - prev > 180) { gaps++; printf "  GAP      %s -> %s (%d min)\n", prevs, $1, (now - prev) / 60 }
      prev = now; prevs = $1
      if ($5 == "0") netdown++
      if ($6 == "0") wl0++
      if ($6 == "x") wlx++
      if ($3 + 0 > maxt) { maxt = $3 + 0; maxts = $1 }
      if ($4 != "\"PLUGGED_AC\"" && $4 != "\"PLUGGED_USB\"") unplugged++
      batt = $2
    }
    END {
      if (!n) { print "  no heartbeat lines yet"; exit }
      printf "  lines    %d, from %s to %s (%.1f h)\n", n, first, last, (t(last) - t(first)) / 3600
      printf "  gaps>3m  %d   boots %d   internet-down lines %d\n", gaps, boots, netdown
      printf "  wakelock re-taken %d   unknown (x) %d   unplugged lines %d\n", wl0, wlx, unplugged
      printf "  max temp %.1f C at %s   battery now %s%%\n", maxt, maxts, batt
    }'
done
