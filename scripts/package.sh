#!/usr/bin/env bash
# Build a Chrome Web Store zip from extension/ into dist/
set -euo pipefail
cd "$(dirname "$0")/.."
version=$(python3 -c 'import json; print(json.load(open("extension/manifest.json"))["version"])')
mkdir -p dist
out="dist/homebase-${version}.zip"
rm -f "$out"
(cd extension && zip -qr -X "../$out" . -x '.*' -x '*/.*' -x '*.local.json')
echo "$out"
