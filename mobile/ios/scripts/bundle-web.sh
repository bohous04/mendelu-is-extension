#!/bin/bash
# Xcode build phase: builds a fresh isplus.js from the repo's web code and puts it into the app bundle.
# It also bundles the MUTATING pattern of scripts/is-guard.mjs (ISPlus/Mutating.swift).
set -euo pipefail

export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
REPO="$(cd "$SRCROOT/../.." && pwd)"
OUT="$TARGET_BUILD_DIR/$UNLOCALIZED_RESOURCES_FOLDER_PATH"
WWW="$DERIVED_FILE_DIR/www"

command -v node >/dev/null || { echo "error: node not found (needed to build isplus.js)"; exit 1; }
cd "$REPO"
node scripts/build.mjs --mobile --outdir "$WWW"
mkdir -p "$OUT"
cp "$WWW/isplus.js" "$OUT/isplus.js"

node -e '
  const src = require("fs").readFileSync("scripts/is-guard.mjs", "utf8");
  const m = /^export const MUTATING = \/(.+)\/i;$/m.exec(src);
  if (!m) { console.error("error: MUTATING not found in scripts/is-guard.mjs"); process.exit(1); }
  process.stdout.write(m[1]);
' > "$OUT/mutating.txt"
