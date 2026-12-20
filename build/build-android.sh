#!/usr/bin/env bash
# Build and sign the Android APK from the shared ui/ + core/ folders.
#
# Needs: Android SDK build-tools 34 and platform android-34 (or set ANDROID_SDK),
# a JDK 11+, ImageMagick (for the launcher icons) and zip.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SDK="${ANDROID_SDK:-$HOME/android-sdk}"

# A JDK is required for javac and keytool.
if ! command -v javac >/dev/null 2>&1; then
  for j in "$HOME"/jdk-*/bin; do
    [ -x "$j/javac" ] && export PATH="$j:$PATH" && break
  done
fi
command -v javac >/dev/null 2>&1 || { echo "javac not found (install a JDK 11+)"; exit 1; }
BT="$SDK/build-tools/34.0.0"
PLATFORM="$SDK/platforms/android-34/android.jar"
WORK="$ROOT/build/.android"
OUT="$ROOT/dist"
NAME="Updraft-0.1.0"

[ -x "$BT/aapt2" ] || { echo "missing $BT/aapt2 (set ANDROID_SDK)"; exit 1; }
[ -f "$PLATFORM" ] || { echo "missing $PLATFORM (set ANDROID_SDK)"; exit 1; }

echo "==> preparing $WORK"
rm -rf "$WORK"
mkdir -p "$WORK/assets/core" "$WORK/res" "$WORK/gen" "$WORK/classes" "$WORK/dex" "$WORK/icons"
cp "$ROOT/ui/index.html" "$ROOT/ui/app.js" "$ROOT/ui/app.css" "$WORK/assets/"
cp "$ROOT/core/updraft-core.js" "$WORK/assets/core/"

echo "==> launcher icons from assets/logo.svg"
for pair in mdpi:48 hdpi:72 xhdpi:96 xxhdpi:144 xxxhdpi:192; do
  d="${pair%%:*}"; px="${pair##*:}"
  mkdir -p "$WORK/res/mipmap-$d"
  convert -background none -resize "${px}x${px}" "$ROOT/assets/logo.svg" "$WORK/res/mipmap-$d/ic_launcher.png" 2>/dev/null
done

echo "==> aapt2 compile"
"$BT/aapt2" compile --dir "$ROOT/shell/android/res" -o "$WORK/res.zip"
"$BT/aapt2" compile --dir "$WORK/res" -o "$WORK/res-icons.zip"

echo "==> aapt2 link"
"$BT/aapt2" link \
  -o "$WORK/base.apk" \
  -I "$PLATFORM" \
  --manifest "$ROOT/shell/android/AndroidManifest.xml" \
  -R "$WORK/res.zip" -R "$WORK/res-icons.zip" \
  --java "$WORK/gen" \
  -A "$WORK/assets" \
  --min-sdk-version 24 --target-sdk-version 34 \
  --version-code 1 --version-name 0.1.0 \
  --auto-add-overlay

echo "==> javac"
find "$ROOT/shell/android/src" "$WORK/gen" -name '*.java' > "$WORK/sources.txt"
javac -source 11 -target 11 -classpath "$PLATFORM" \
  -d "$WORK/classes" @"$WORK/sources.txt"

echo "==> d8"
find "$WORK/classes" -name '*.class' > "$WORK/classes.txt"
"$BT/d8" --lib "$PLATFORM" --min-api 24 --output "$WORK/dex" @"$WORK/classes.txt"

echo "==> packaging"
cp "$WORK/base.apk" "$WORK/unsigned.apk"
(cd "$WORK/dex" && zip -q -X "$WORK/unsigned.apk" classes.dex)
"$BT/zipalign" -f 4 "$WORK/unsigned.apk" "$WORK/aligned.apk"

KEYSTORE="${UPDRAFT_KEYSTORE:-$ROOT/build/updraft-release.jks}"
if [ ! -f "$KEYSTORE" ]; then
  echo "==> creating a release keystore at $KEYSTORE"
  keytool -genkeypair -v \
    -keystore "$KEYSTORE" -storepass updraft2026 -keypass updraft2026 \
    -alias updraft -keyalg RSA -keysize 2048 -validity 10950 \
    -dname "CN=Updraft, OU=Release, O=Shenouda Emad, L=Alexandria, C=EG" >/dev/null 2>&1
fi

mkdir -p "$OUT"
echo "==> signing"
"$BT/apksigner" sign \
  --ks "$KEYSTORE" --ks-pass pass:updraft2026 --key-pass pass:updraft2026 \
  --v1-signing-enabled true --v2-signing-enabled true --v3-signing-enabled true \
  --out "$OUT/$NAME.apk" "$WORK/aligned.apk"

"$BT/apksigner" verify --print-certs "$OUT/$NAME.apk" | head -8
ls -lh "$OUT/$NAME.apk"
echo "==> done"
