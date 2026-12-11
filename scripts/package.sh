#!/usr/bin/env bash
# 打 Chrome 应用商店用的 zip，放在 dist/，然后检查包的内容（HB-015，说明见 docs/RELEASE.md）。
# 只打包 git 跟踪的 extension/ 文件：没提交的新文件、import.local.json 这类私有配置都不会进包。
set -euo pipefail
cd "$(dirname "$0")/.."
version=$(node -p 'require("./extension/manifest.json").version')
mkdir -p dist
out="dist/homebase-${version}.zip"
rm -f "$out"
(cd extension && git ls-files -z | LC_ALL=C sort -z | xargs -0 zip -q -X -D "../$out")
node scripts/check.mjs --zip "$out"
echo "$out"
