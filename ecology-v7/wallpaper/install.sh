#!/bin/bash
# Keep the existing .previous and every subsequent rollback bundle.
set -euo pipefail
cd "$(dirname "$0")"
name="World Aquarium Wallpaper.app"
src="$PWD/.build/$name"
dest="/Applications/$name"
verify() {
  codesign --verify --deep --strict "$1" &&
    [[ "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$1/Contents/Info.plist")" == local.world-aquarium.wallpaper-v7 ]]
}
verify "$src"
[[ ! -L "$dest" ]] || exit 1
if [[ -e "$dest" ]]; then
  [[ "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$dest/Contents/Info.plist")" == local.world-aquarium.wallpaper-v7 ]] || exit 1
  if diff -qr "$src" "$dest" >/dev/null && verify "$dest"; then
    echo "unchanged: $dest"
    exit 0
  fi
fi
stage=$(mktemp -d "/Applications/.aquarium-install.XXXXXX")
trap 'rmdir "$stage" 2>/dev/null || true' EXIT
ditto "$src" "$stage/$name"
verify "$stage/$name"
diff -qr "$src" "$stage/$name"
backup=""
if [[ -e "$dest" ]]; then
  backup="$dest.previous.$(date -u +%Y%m%dT%H%M%SZ)"
  [[ ! -e "$backup" && ! -L "$backup" ]] || { echo "Backup collision: $backup" >&2; exit 1; }
  mv "$dest" "$backup"
  echo "backup: $backup"
fi
if ! mv "$stage/$name" "$dest" || ! verify "$dest"; then
  echo "Install failed; staging directory: $stage" >&2
  if [[ -e "$dest" && ! -e "$stage/$name" ]]; then mv "$dest" "$stage/$name"; fi
  if [[ -n "$backup" && ! -e "$dest" ]]; then mv "$backup" "$dest"; fi
  exit 1
fi
echo "$dest"
