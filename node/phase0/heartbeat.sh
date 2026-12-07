#!/data/data/com.termux/files/usr/bin/bash
# Phase 0 uptime test: one line per minute.
# Columns: time, battery %, temperature C, plugged, internet reachable (1/0),
#          wake lock (1 = Termux's wake lock was held, 0 = it was missing and was re-taken,
#                     x = can't check (no DUMP permission), so it is re-taken blindly every loop)
# Gaps between lines = Termux was killed, frozen, or the phone slept. "BOOT" lines = phone rebooted.
#
# Why the wake-lock check: itel (Transsion) and realme (ColorOS) power managers release
# Termux's wake lock on the system side (seen after unplug + screen off). Termux still thinks
# it holds the lock, so a plain `termux-wake-lock` is ignored. We check the real state with
# `dumpsys power` (needs: adb shell pm grant com.termux android.permission.DUMP) and force a
# fresh lock with unlock + lock when it is missing.
LOG="$HOME/heartbeat.csv"
while true; do
  pw=$(/system/bin/dumpsys power 2>&1)
  if ! printf '%s\n' "$pw" | grep -q 'Wake Locks:'; then
    wl=x   # no DUMP permission: can't see the lock, so force a fresh one every loop
  elif printf '%s\n' "$pw" | grep "'termux:service-wakelock'" | grep -qv DISABLED; then
    wl=1   # matched only the active-lock line ('quoted' tag), not the itel's history lines
  else
    wl=0
  fi
  if [ "$wl" != 1 ]; then
    termux-wake-unlock
    termux-wake-lock
  fi
  bat=$(timeout 15 termux-battery-status | jq -r '[.percentage, .temperature, .plugged] | @csv')
  if curl -s -m 5 -o /dev/null https://1.1.1.1; then net=1; else net=0; fi
  echo "$(date +%Y-%m-%dT%H:%M:%S%z),$bat,$net,$wl" >> "$LOG"
  sleep 60
done
