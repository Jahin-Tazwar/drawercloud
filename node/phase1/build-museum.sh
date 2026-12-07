#!/data/data/com.termux/files/usr/bin/bash
# Build Ente's server (museum) natively in Termux. Run on the node: ~/bin/build-museum.sh
# Source: sparse clone of github.com/ente/ente (server/ only) in ~/src/ente.
# Output: ~/src/ente/server/museum  (museum must run with ~/src/ente/server as its working
#         directory: it loads migrations/, mail-templates/, web-templates/ from there).
set -euo pipefail
pkg install -y libsodium clang pkg-config >/dev/null 2>&1
cd ~/src/ente/server

# Local patch (the only one): museum's Prometheus metrics server is hard-coded to ":2112", i.e. every
# network interface including home Wi-Fi. Bind it to loopback instead. The API port itself is set by
# http.host/http.port in museum.yaml and needs no patch.
sed -i 's|Addr: ":2112"|Addr: "127.0.0.1:2112"|' cmd/museum/main.go
grep -q 'Addr: "127.0.0.1:2112"' cmd/museum/main.go || { echo "metrics patch did not apply - check main.go"; exit 1; }

# Local patch 2: museum's two database pools allow 80 + 100 open (50 + 50 idle) connections, far
# beyond this node's max_connections = 30 (low-RAM tuning). Cap them at 6 + 3 open (2 + 1 idle), so
# two museums (production + the pool test museum) fit, with room left for psql and backups.
# SetMaxIdleConns(50) appears twice, so each edit is anchored on the line after it. Idempotent.
sed -i '/db\.SetMaxIdleConns(50)/{N;s/SetMaxIdleConns(50)\(\n\tdb\.SetMaxOpenConns\)(80)/SetMaxIdleConns(2)\1(6)/;s/SetMaxIdleConns(50)\(\n\tdb\.SetMaxOpenConns\)(100)/SetMaxIdleConns(1)\1(3)/}' cmd/museum/main.go
[ "$(grep -cE 'SetMaxIdleConns\((2|1)\)|SetMaxOpenConns\((6|3)\)' cmd/museum/main.go)" = 4 ] \
  || { echo "DB pool patch did not apply - check main.go"; exit 1; }

echo "building museum at $(git -C ~/src/ente log -1 --format='%h %cs')"
start=$(date +%s)
CGO_ENABLED=1 GOFLAGS=-p=2 go build -trimpath -ldflags "-s -w" -o museum ./cmd/museum
echo "build ok in $(( $(date +%s) - start ))s, $(du -h museum | cut -f1)"
