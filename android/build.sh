#!/usr/bin/env bash
# Build TechShort Studio Mobile APK (WebView Studio + embedded pm-node AAR).
#
# Usage:
#   npm run android:apk        # builds mobile web assets, pack and APK
#   bash android/build.sh      # only packages existing android/assets
#
# Environment overrides:
#   JAVA_HOME / ANDROID_SDK_ROOT / BUILD_TOOLS / ANDROID_JAR
#   NODE_AAR / ANDROID_ABIS / KEYSTORE / OUT_APK
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(cd "$ROOT_DIR/.." && pwd)"
if [ -z "${JAVA_HOME:-}" ]; then
  if [ -x "$HOME/.local/opt/jdk-17/bin/javac" ]; then JAVA_HOME="$HOME/.local/opt/jdk-17";
  elif command -v javac >/dev/null 2>&1; then JAVA_HOME="$(dirname "$(dirname "$(readlink -f "$(command -v javac)")")")";
  else JAVA_HOME="$HOME/.local/opt/jdk-17"; fi
fi
SDK_ROOT="${ANDROID_SDK_ROOT:-${ANDROID_HOME:-$HOME/Android/Sdk}}"
if [ -z "${BUILD_TOOLS:-}" ]; then
  if [ -d "$SDK_ROOT/build-tools/36.0.0" ]; then BUILD_TOOLS="$SDK_ROOT/build-tools/36.0.0";
  else BUILD_TOOLS="$(find "$SDK_ROOT/build-tools" -mindepth 1 -maxdepth 1 -type d | sort -V | tail -1)"; fi
fi
ANDROID_JAR="${ANDROID_JAR:-$SDK_ROOT/platforms/android-35/android.jar}"
NODE_AAR="${NODE_AAR:-$ROOT_DIR/libs/hb-pm-node-android-0.1.0.aar}"
ANDROID_ABIS="${ANDROID_ABIS:-arm64-v8a,armeabi-v7a,x86_64}"
OUT_APK="${OUT_APK:-$ROOT_DIR/build/techshort-studio-mobile.apk}"

if [ ! -x "$JAVA_HOME/bin/javac" ]; then
  echo "build: javac not found at $JAVA_HOME/bin/javac (set JAVA_HOME)" >&2
  exit 1
fi
[ -f "$ANDROID_JAR" ] || { echo "build: android.jar not found: $ANDROID_JAR" >&2; exit 1; }
[ -x "$BUILD_TOOLS/aapt2" ] || { echo "build: aapt2 not found in $BUILD_TOOLS" >&2; exit 1; }
[ -f "$NODE_AAR" ] || { echo "build: pm-node AAR not found: $NODE_AAR" >&2; exit 1; }
[ -f "$ROOT_DIR/assets/studio/mobile.html" ] || { echo "build: missing android/assets/studio/mobile.html; run npm run android:web first" >&2; exit 1; }
[ -f "$ROOT_DIR/assets/pm-pack/pack.yaml" ] || { echo "build: missing android/assets/pm-pack/pack.yaml; run npm run android:web first" >&2; exit 1; }

export PATH="$JAVA_HOME/bin:$BUILD_TOOLS:$PATH"

BUILD_DIR="$ROOT_DIR/build"
rm -rf "$BUILD_DIR"
mkdir -p "$BUILD_DIR/libs" "$BUILD_DIR/native" "$BUILD_DIR/gen" \
         "$BUILD_DIR/classes" "$BUILD_DIR/dex" "$BUILD_DIR/apk" "$BUILD_DIR/assets" "$BUILD_DIR/aar-assets"

echo "[1/8] Extracting pm-node AAR classes, native libraries and assets..."
unzip -p "$NODE_AAR" classes.jar > "$BUILD_DIR/libs/pm-node.jar"
unzip -l "$NODE_AAR" > "$BUILD_DIR/aar-list.txt"
for abi in ${ANDROID_ABIS//,/ }; do
  mkdir -p "$BUILD_DIR/native/$abi"
  if grep -q "jni/$abi/libpm_node.so" "$BUILD_DIR/aar-list.txt"; then
    unzip -p "$NODE_AAR" "jni/$abi/libpm_node.so" > "$BUILD_DIR/native/$abi/libpm_node.so"
  else
    echo "build: AAR has no native library for ABI $abi" >&2
    exit 1
  fi
done
if grep -q ' assets/' "$BUILD_DIR/aar-list.txt"; then
  unzip -q "$NODE_AAR" 'assets/*' -d "$BUILD_DIR/aar-assets"
  if [ -d "$BUILD_DIR/aar-assets/assets" ]; then
    cp -R "$BUILD_DIR/aar-assets/assets/." "$BUILD_DIR/assets/"
  fi
fi
cp -R "$ROOT_DIR/assets/." "$BUILD_DIR/assets/"

echo "[2/8] Linking manifest, resources and bundled assets with aapt2..."
"$BUILD_TOOLS/aapt2" compile --dir "$ROOT_DIR/res" -o "$BUILD_DIR/res.zip"
"$BUILD_TOOLS/aapt2" link \
  -o "$BUILD_DIR/base.apk" \
  -I "$ANDROID_JAR" \
  --manifest "$ROOT_DIR/AndroidManifest.xml" \
  -A "$BUILD_DIR/assets" \
  --java "$BUILD_DIR/gen" \
  --min-sdk-version 28 \
  --target-sdk-version 35 \
  "$BUILD_DIR/res.zip"

echo "[3/8] Compiling TechShort Android sources..."
find "$ROOT_DIR/src" "$BUILD_DIR/gen" -name "*.java" > "$BUILD_DIR/sources.txt"
"$JAVA_HOME/bin/javac" \
  --release 11 \
  -encoding UTF-8 \
  -Xlint:-options \
  -cp "$ANDROID_JAR:$BUILD_DIR/libs/pm-node.jar" \
  -d "$BUILD_DIR/classes" \
  @"$BUILD_DIR/sources.txt"

echo "[4/8] Dexing app + PM Node AAR classes with d8..."
"$BUILD_TOOLS/d8" \
  --min-api 28 \
  --lib "$ANDROID_JAR" \
  --output "$BUILD_DIR/dex" \
  $(find "$BUILD_DIR/classes" -name "*.class") \
  "$BUILD_DIR/libs/pm-node.jar"

echo "[5/8] Packaging APK with native libraries..."
cp "$BUILD_DIR/base.apk" "$BUILD_DIR/unsigned.apk"
(cd "$BUILD_DIR/dex" && zip -q -u "$BUILD_DIR/unsigned.apk" classes.dex)
for abi in ${ANDROID_ABIS//,/ }; do
  mkdir -p "$BUILD_DIR/apk/lib/$abi"
  cp "$BUILD_DIR/native/$abi/libpm_node.so" "$BUILD_DIR/apk/lib/$abi/libpm_node.so"
  (cd "$BUILD_DIR/apk" && zip -q -0 -u "$BUILD_DIR/unsigned.apk" "lib/$abi/libpm_node.so")
done

echo "[6/8] Aligning APK..."
"$BUILD_TOOLS/zipalign" -f -p 4 "$BUILD_DIR/unsigned.apk" "$BUILD_DIR/aligned.apk"

echo "[7/8] Signing APK..."
KEYSTORE="${KEYSTORE:-$HOME/.android/debug.keystore}"
if [ ! -f "$KEYSTORE" ]; then
  mkdir -p "$(dirname "$KEYSTORE")"
  "$JAVA_HOME/bin/keytool" -genkeypair -v \
    -keystore "$KEYSTORE" -storepass android -keypass android \
    -alias androiddebugkey -keyalg RSA -keysize 2048 -validity 10000 \
    -dname "CN=TechShort Studio,O=Debug,C=CN" >/dev/null 2>&1
fi
mkdir -p "$(dirname "$OUT_APK")"
"$BUILD_TOOLS/apksigner" sign \
  --ks "$KEYSTORE" \
  --ks-pass pass:android \
  --key-pass pass:android \
  --ks-key-alias androiddebugkey \
  --out "$OUT_APK" \
  "$BUILD_DIR/aligned.apk"

echo "[8/8] Verifying APK..."
"$BUILD_TOOLS/apksigner" verify "$OUT_APK"
"$BUILD_TOOLS/aapt2" dump badging "$OUT_APK" | grep -E "^package:|^sdkVersion:|^targetSdkVersion:|^application-label:" || true
echo "Built: $OUT_APK"
ls -lh "$OUT_APK"
