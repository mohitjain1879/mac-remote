#!/bin/bash
# Assembles the public repository layout (android-app/ + mac-app/ + README.md) from this project.
# Usage: bash github/export.sh OUT_DIR [path/to/mac-remote.apk]
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="${1:?output folder}"
rm -rf "$OUT"; mkdir -p "$OUT/android-app" "$OUT/mac-app"
tar -C "$ROOT/expo" --exclude=./node_modules --exclude=./.expo --exclude=./dist --exclude=./web-build \
    --exclude=./android --exclude=./ios --exclude='*.tsbuildinfo' --exclude='*.log' -cf - . | tar -C "$OUT/android-app" -xf -
tar -C "$ROOT/mac-helper" --exclude=__pycache__ --exclude=./README.md -cf - . | tar -C "$OUT/mac-app" -xf -
cp "$ROOT/github/README.md" "$OUT/README.md"
printf 'node_modules/\n.DS_Store\n__pycache__/\n' > "$OUT/.gitignore"
[ -n "$2" ] && cp "$2" "$OUT/android-app/mac-remote.apk"
echo "Exported to $OUT"
