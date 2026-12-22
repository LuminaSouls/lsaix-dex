#!/usr/bin/env bash
# Restore binary image assets from base64 copies in assets-b64/.
# (The initial GitHub upload channel was text-only; see README.)
set -euo pipefail
cd "$(dirname "$0")/.."
find assets-b64 -name '*.b64' -print0 | while IFS= read -r -d '' f; do
  dest="${f#assets-b64/}"; dest="${dest%.b64}"
  mkdir -p "$(dirname "$dest")"
  base64 -d "$f" > "$dest"
  echo "restored $dest"
done
