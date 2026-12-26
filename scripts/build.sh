#!/usr/bin/env bash
# Build the WebAssembly core and assemble the publishable site into dist/.
set -euo pipefail
cd "$(dirname "$0")/.."

if ! command -v blood >/dev/null 2>&1; then
  echo "blood is not installed. Install: https://github.com/anomalyco/blood" >&2
  exit 1
fi

mkdir -p dist
blood build crimson.cb_new \
  --emit cdylib --target wasm32-unknown-unknown \
  -o dist/app.wasm

rm -rf dist/css dist/js dist/index.html
cp -R site/. dist/

if command -v node >/dev/null 2>&1; then
  node scripts/sim.mjs dist/app.wasm
fi

echo "dist/ ready: $(du -h dist/app.wasm | cut -f1) wasm + site"
