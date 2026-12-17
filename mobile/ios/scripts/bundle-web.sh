#!/bin/bash
# Xcode build phase: builds a fresh isplus.js from the repo's web code and puts it into the app bundle.
# Debug builds also get the MUTATING pattern of scripts/shot.mjs, which the test mode blocks.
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

if [ "$CONFIGURATION" = "Debug" ]; then
  node -e '
    const src = require("fs").readFileSync("scripts/shot.mjs", "utf8");
    const m = /^const MUTATING = \/(.+)\/i;$/m.exec(src);
    if (!m) { console.error("error: MUTATING not found in scripts/shot.mjs"); process.exit(1); }
    process.stdout.write(m[1]);
  ' > "$OUT/mutating.txt"
else
  rm -f "$OUT/mutating.txt"
fi
