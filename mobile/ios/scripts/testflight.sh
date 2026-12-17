#!/bin/bash
# Archives a Release build of IS Mendelu+ and uploads it to App Store Connect, where it appears in TestFlight.
# Release builds have no test mode. Needs, once: the app record for cz.bohous04.isplus in App Store Connect
# (see mobile/ios/README.md) and either Xcode signed in to team M7DTH7N466 (Settings > Accounts) or an
# App Store Connect API key in ASC_KEY_PATH, ASC_KEY_ID and ASC_ISSUER_ID.
# Usage: mobile/ios/scripts/testflight.sh            (build number: UTC timestamp)
#        BUILD_NUMBER=42 mobile/ios/scripts/testflight.sh
set -euo pipefail
cd "$(dirname "$0")/.."

BUILD="${BUILD_NUMBER:-$(date -u +%Y%m%d%H%M)}"
OUT="build/testflight"
auth=()
if [ -n "${ASC_KEY_PATH:-}" ]; then
  auth=(-authenticationKeyPath "$ASC_KEY_PATH" -authenticationKeyID "${ASC_KEY_ID:?ASC_KEY_ID missing}" -authenticationKeyIssuerID "${ASC_ISSUER_ID:?ASC_ISSUER_ID missing}")
fi

xcodegen generate
rm -rf "$OUT"
xcodebuild archive -project ISPlus.xcodeproj -scheme ISPlus -configuration Release \
  -destination generic/platform=iOS -archivePath "$OUT/ISPlus.xcarchive" \
  CURRENT_PROJECT_VERSION="$BUILD" -allowProvisioningUpdates ${auth[@]+"${auth[@]}"}
xcodebuild -exportArchive -archivePath "$OUT/ISPlus.xcarchive" -exportOptionsPlist scripts/ExportOptions.plist \
  -exportPath "$OUT/export" -allowProvisioningUpdates ${auth[@]+"${auth[@]}"}
echo "Uploaded build $BUILD. It shows in App Store Connect > TestFlight once Apple has processed it (usually 5-30 min)."
