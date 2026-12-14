#!/usr/bin/env bash
# Builds the signed Android App Bundle (.aab) to upload to Google Play.
# README, "Release build (Android)". Run from anywhere:
#
#   mobile/scripts/build-android-release.sh VERSION_CODE [gradle options]
#
# VERSION_CODE is a whole number, higher than every build uploaded to the
# app's Play listing before. Gradle options are passed on, for example
# -PparlettoAppId=org.example.chat. The version name is Parletto's version
# (lib/parletto.rb), or PARLETTO_VERSION_NAME.
#
# Signs with the upload key in android/keystore.properties or the
# PARLETTO_KEYSTORE_* variables (app/build.gradle), and stops without one.
# Prints the bundle's path and the upload certificate's SHA-256, never a
# password.
set -euo pipefail

cd "$(dirname "$0")/.."
MOBILE=$PWD

fail() {
  echo "build-android-release: $*" >&2
  exit 1
}

VERSION_CODE=${1:-}
if [[ ! $VERSION_CODE =~ ^[1-9][0-9]{0,9}$ ]] || ((VERSION_CODE > 2100000000)); then
  fail "usage: $0 VERSION_CODE [gradle options] (VERSION_CODE: 1 to 2100000000, higher than the last upload)"
fi
shift

VERSION_NAME=${PARLETTO_VERSION_NAME:-$(sed -n 's/^ *VERSION = "\(.*\)"$/\1/p' ../lib/parletto.rb)}
[[ -n $VERSION_NAME ]] || fail "no version in lib/parletto.rb; set PARLETTO_VERSION_NAME"

if [[ ! -f android/keystore.properties && -z ${PARLETTO_KEYSTORE_FILE:-} ]]; then
  fail "no upload key: create android/keystore.properties or set PARLETTO_KEYSTORE_FILE and the other PARLETTO_KEYSTORE_* variables (README, \"Release build (Android)\")"
fi

# Gradle needs JDK 21. On a Mac, Android Studio's bundled one will do.
java_major() {
  local major
  major=$("$1" -version 2>&1 | sed -n 's/.* version "\([0-9]*\).*/\1/p' | head -1) || true
  echo "${major:-0}"
}
STUDIO_JBR="/Applications/Android Studio.app/Contents/jbr/Contents/Home"
if (($(java_major "${JAVA_HOME:+$JAVA_HOME/bin/}java") < 21)); then
  [[ -x $STUDIO_JBR/bin/java ]] || fail "Gradle needs JDK 21 or newer: set JAVA_HOME"
  export JAVA_HOME=$STUDIO_JBR
fi
JDK_BIN=${JAVA_HOME:+$JAVA_HOME/bin/}

# The server the app opens: plugins.ParlettoServer.defaultUrl, or none, so
# the connect page asks (docs/mobile.md, "Which server the app loads")
SERVER=$(node -p 'require("./capacitor.config.json").plugins?.ParlettoServer?.defaultUrl || ""')

npm ci
npx cap sync android

(cd android && ./gradlew --quiet bundleRelease \
  -PparlettoVersionCode="$VERSION_CODE" -PparlettoVersionName="$VERSION_NAME" "$@")

AAB=$MOBILE/android/app/build/outputs/bundle/release/app-release.aab
[[ -f $AAB ]] || fail "gradle finished but $AAB is missing"
# Not -strict: an upload key is self-signed, which -strict counts as an error.
# An unsigned bundle exits 0 too, with "jar is unsigned."
"${JDK_BIN}jarsigner" -verify "$AAB" | grep -qx "jar verified." ||
  fail "$AAB is not signed; check the release signing config"
SHA256=$("${JDK_BIN}keytool" -printcert -jarfile "$AAB" | sed -n 's/^[[:space:]]*SHA256: //p' | head -1)
PUSH="off: no android/app/google-services.json"
[[ -f android/app/google-services.json ]] && PUSH="on (android/app/google-services.json)"

echo
echo "Bundle:      $AAB"
echo "Version:     $VERSION_NAME ($VERSION_CODE)"
echo "Server:      ${SERVER:-none (the connect page asks)}"
echo "Push:        $PUSH"
echo "Upload cert: SHA-256 $SHA256"
