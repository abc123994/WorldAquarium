#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
if [[ -x "/Applications/World Aquarium Wallpaper.app/Contents/MacOS/WorldAquariumWallpaper" ]]; then
  exec open -g "/Applications/World Aquarium Wallpaper.app"
fi
app="$PWD/.build/World Aquarium Wallpaper.app"
[[ -x "$app/Contents/MacOS/WorldAquariumWallpaper" ]] || ./build.sh
open -a "$app"
