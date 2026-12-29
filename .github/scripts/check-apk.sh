#!/usr/bin/env bash
# Fails unless the APK is properly signed and actually contains the app.
#
# The check this replaces ran `keytool -printcert -jarfile` on the APK. That prints "Not a signed jar
# file" for an APK - APKs are signed with the v2/v3 scheme, not as a JAR - and it still exits 0, so
# the check passed for anything, including the empty 27 KB APK that was published as v1.0.0. This
# script uses apksigner, which understands the scheme the APK is really signed with, and then looks
# inside the file for the page and the app's own classes, so an APK that is signed but empty cannot
# pass either.
set -euo pipefail

apk="${1:-}"
if [ -z "$apk" ] || [ ! -f "$apk" ]; then
  echo "::error::no APK to check at '${apk:-<empty>}'"
  exit 1
fi

sdk="${ANDROID_SDK_ROOT:-${ANDROID_HOME:-}}"
apksigner=""
if [ -n "$sdk" ] && [ -d "$sdk/build-tools" ]; then
  # The newest build-tools on the runner; `sort -V` puts 35.0.0 above 9.0.0.
  latest="$(ls -d "$sdk"/build-tools/*/ 2>/dev/null | sort -V | tail -1)"
  if [ -n "$latest" ] && [ -x "${latest}apksigner" ]; then
    apksigner="${latest}apksigner"
  fi
fi
if [ -z "$apksigner" ]; then
  echo "::error::apksigner not found under \$ANDROID_SDK_ROOT/build-tools"
  exit 1
fi

echo "Checking $apk with $apksigner"
# --print-certs also shows which key signed it, so a build signed with the wrong key is visible.
"$apksigner" verify --print-certs "$apk"

# Read the listing once: `unzip -l ... | grep -q` trips over pipefail, because grep exits as soon as
# it matches and unzip then dies of SIGPIPE, which would fail the step on a good APK.
listing="$(unzip -l "$apk")"
case "$listing" in
  *assets/index.html*) ;;
  *)
    echo "::error::$apk does not contain assets/index.html, so the app's page is missing from it"
    exit 1
    ;;
esac

dex="$(mktemp)"
unzip -p "$apk" 'classes*.dex' > "$dex"
if ! grep -aq 'MainActivity' "$dex"; then
  rm -f "$dex"
  echo "::error::$apk does not contain the app's own classes, so it is a shell with no code"
  exit 1
fi
rm -f "$dex"

echo "Signed, and it contains the page and the app."
