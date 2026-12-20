#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p .build
if [[ ${1:-} == --export || ! -s .build/river.vtx || ! -s .build/river.idx || ! -s .build/river.json || export.py -nt .build/river.json || river_fish.py -nt .build/river.json || art_refs/measurements.json -nt .build/river.json || habitat.py -nt .build/river.json || ../art/art-integration/river-live.blend -nt .build/river.json ]]; then
    blender=${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}
    [[ -x "$blender" ]] || { echo 'Blender is required to export the missing river mesh (set BLENDER).' >&2; exit 1; }
  unset RIVER_ART_OUT
  "$blender" -b ../art/art-integration/river-live.blend --python-exit-code 1 -P export.py
fi
if [[ ! -s .build/river.clearance || .build/river.vtx -nt .build/river.clearance || .build/river.idx -nt .build/river.clearance || river_field.cpp -nt .build/river.clearance ]]; then
    ./make_field.sh
fi
app="$PWD/.build/World Aquarium Wallpaper.app"
stage="$(mktemp -d "$PWD/.build/stage.XXXXXX")"
trap 'if [[ -d "$stage" ]]; then /bin/rm -r "$stage"; fi' EXIT
bundle="$stage/World Aquarium Wallpaper.app"
resources="$bundle/Contents/Resources"
mkdir -p "$bundle/Contents/MacOS" "$resources/ecology/wallpaper"
xcrun -sdk macosx metal -c River.metal -o "$stage/river.air"
xcrun -sdk macosx metallib "$stage/river.air" -o "$resources/River.metallib"
xcrun -sdk macosx swiftc -O -target "$(uname -m)-apple-macos13.0" \
    -framework AppKit -framework MetalKit -framework CoreGraphics \
    Swimming.swift Motion.swift Predation.swift VisualEvents.swift Wallpaper.swift -o "$bundle/Contents/MacOS/WorldAquariumWallpaper"
cp Info.plist "$bundle/Contents/"
cp .build/river.{json,vtx,idx,clearance} "$resources/"
mkdir -p "$resources/ecology/desktop_app"
cp ../desktop_app/{world,sync_client}.py "$resources/ecology/desktop_app/"

cp state.py "$resources/ecology/wallpaper/"
# A clean seed only, never include private event history or a developer checkout path.
printf '%s' '{"world_day":0,"events":[]}' > "$resources/seed-world.json"
codesign --force --sign - "$bundle"
codesign --verify --strict "$bundle"
if [[ -e "$app" ]]; then mv "$app" "$stage/previous.app"; fi
mv "$bundle" "$app"
printf '%s\n' "$app"
