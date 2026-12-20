#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
project=world-aquarium-v7
compose=(docker compose -p "$project")
# R2 initializes /data/r2-state.json only if absent. Keep the Compose volume.
"${compose[@]}" up --build --wait -d world-sync
curl --noproxy '*' -fsS http://127.0.0.1:8878/health
echo
