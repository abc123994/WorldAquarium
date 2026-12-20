#!/bin/bash
# Always package the fresh R2 seed, never a snapshot of the operator's world.
set -euo pipefail
cd "$(dirname "$0")"
tmp=$(mktemp -d)
port=$(node -e "const s=require('net').createServer();s.listen(0,'127.0.0.1',()=>{console.log(s.address().port);s.close()})")
R2_WALLPAPER_ONLY=0 PORT="$port" R2_HOST=127.0.0.1 R2_DB="$tmp/r2-state.json" node ../ecology-v7/desktop_app/r2-authority.mjs &
pid=$!
trap 'kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; unlink "$tmp/r2-state.json" 2>/dev/null || true; rmdir "$tmp"' EXIT
url="http://127.0.0.1:$port"
for i in {1..50}; do
    kill -0 "$pid"
    if curl -sf "$url/health" >/dev/null; then break; fi
    sleep .1
done
SERVER="${SERVER:-http://127.0.0.1:8878}" SNAPSHOT_SERVER="$url" node pack.mjs
