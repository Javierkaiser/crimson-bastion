#!/usr/bin/env bash
# Publish dist/ to here.now. Requires ~/.herenow/credentials (or $HERENOW_API_KEY).
set -euo pipefail
cd "$(dirname "$0")/.."

PUBLISH="${HERENOW_PUBLISH:-/home/ubuntu/.hermes/skills/productivity/here-now/scripts/publish.sh}"
SLUG="${1:-}"

if [[ -n "$SLUG" ]]; then
  bash "$PUBLISH" dist --slug "$SLUG" --client hermes --title "Crimson Bastion" \
    --description "A blood and iron tower defense. Thirty waves, WebAssembly core, no backend."
else
  bash "$PUBLISH" dist --client hermes --title "Crimson Bastion" \
    --description "A blood and iron tower defense. Thirty waves, WebAssembly core, no backend."
fi
