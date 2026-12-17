#!/bin/zsh
# Builds the signed release APK of IS Mendelu+ for Android.
#
# The keystore lives outside the repo (~/.config/isplus-android/release.jks); its password only in the
# macOS Keychain (service isplus-android-keystore). The password goes to apksigner through an
# environment variable of that one command, never through argv, a file or the log.
#
# Output: app/build/outputs/apk/release/isplus-<version>.apk
set -euo pipefail

KEYSTORE=~/.config/isplus-android/release.jks
cd "${0:A:h}/.."

[[ -f $KEYSTORE ]] || { echo "release.sh: keystore $KEYSTORE not found" >&2; exit 1; }
[[ -x ${JAVA_HOME:-}/bin/java ]] || java -version >/dev/null 2>&1 || { echo "release.sh: no JDK, set JAVA_HOME (JDK 17+)" >&2; exit 1; }
SDK=${ANDROID_HOME:-$(sed -n 's/^sdk\.dir=//p' local.properties 2>/dev/null)}
[[ -d $SDK ]] || { echo "release.sh: set ANDROID_HOME or sdk.dir in local.properties" >&2; exit 1; }
BUILD_TOOLS=$SDK/build-tools/$(ls -1 "$SDK/build-tools" | sort -V | tail -1)

./gradlew -q assembleRelease

OUT=app/build/outputs/apk/release
VERSION=$(sed -n 's/.*"versionName": *"\([^"]*\)".*/\1/p' $OUT/output-metadata.json)
ALIGNED=$OUT/aligned-unsigned.apk
SIGNED=$OUT/isplus-$VERSION.apk
"$BUILD_TOOLS/zipalign" -P 16 -f 4 $OUT/app-release-unsigned.apk $ALIGNED
ISPLUS_KS_PASS=$(security find-generic-password -s isplus-android-keystore -a isplus-android -w) \
  "$BUILD_TOOLS/apksigner" sign --ks $KEYSTORE --ks-key-alias isplus --ks-pass env:ISPLUS_KS_PASS --out $SIGNED $ALIGNED
rm -f $ALIGNED $SIGNED.idsig
"$BUILD_TOOLS/apksigner" verify --print-certs $SIGNED | grep -E "Signer #1 certificate (DN|SHA-256)"
echo "$SIGNED ($(du -h $SIGNED | cut -f1))"
