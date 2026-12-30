#!/usr/bin/env bash
set -e
SDK=/opt/android-sdk
BT="$SDK/build-tools/34.0.0"
JAR="$SDK/platforms/android-34/android.jar"
ROOT="$(cd "$(dirname "$0")" && pwd)/app/src/main"
OUT="$(cd "$(dirname "$0")" && pwd)/build"
FINAL="/workspace/词光英语-小学英语1-6年级.apk"

mkdir -p "$OUT/gen" "$OUT/classes" "$OUT/dex"
rm -f "$OUT/res.zip" "$OUT/res.apk" "$OUT/aligned.apk" "$FINAL"

echo "[1/7] 编译资源..."
"$BT/aapt2" compile --dir "$ROOT/res" -o "$OUT/res.zip"

echo "[2/7] 链接资源与离线词库..."
"$BT/aapt2" link \
  -o "$OUT/res.apk" \
  -I "$JAR" \
  --manifest "$ROOT/AndroidManifest.xml" \
  --java "$OUT/gen" \
  -R "$OUT/res.zip" \
  -A "$ROOT/assets" \
  --auto-add-overlay \
  --min-sdk-version 24 \
  --target-sdk-version 34 \
  --version-code 1 \
  --version-name 1.0.0

echo "[3/7] 编译 Java..."
javac --release 11 -cp "$JAR" -d "$OUT/classes" \
  "$OUT/gen/com/wordglow/english/R.java" \
  "$ROOT/java/com/wordglow/english/MainActivity.java"

echo "[4/7] 生成 DEX..."
"$BT/d8" --lib "$JAR" --min-api 24 --output "$OUT/dex" "$OUT/classes/com/wordglow/english/"*.class

echo "[5/7] 打包 DEX..."
python3 - "$OUT/res.apk" "$OUT/dex/classes.dex" <<'PY'
import sys, zipfile
apk, dex = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(apk, 'a', zipfile.ZIP_DEFLATED) as z:
    z.write(dex, 'classes.dex')
PY

echo "[6/7] 对齐..."
"$BT/zipalign" -f -p 4 "$OUT/res.apk" "$OUT/aligned.apk"

echo "[7/7] 签名..."
if [ ! -f "$OUT/wordglow.jks" ]; then
  keytool -genkeypair -v -keystore "$OUT/wordglow.jks" -alias wordglow \
    -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass wordglow123 -keypass wordglow123 \
    -dname "CN=WordGlow, OU=Education, O=WordGlow, L=Beijing, ST=Beijing, C=CN" >/dev/null 2>&1
fi
"$BT/apksigner" sign \
  --ks "$OUT/wordglow.jks" \
  --ks-pass pass:wordglow123 \
  --key-pass pass:wordglow123 \
  --v1-signing-enabled true \
  --v2-signing-enabled true \
  --out "$FINAL" \
  "$OUT/aligned.apk"

echo "验证签名:"
"$BT/apksigner" verify --print-certs "$FINAL" | head -12
echo "APK 信息:"
"$BT/aapt" dump badging "$FINAL" | head -12
ls -lh "$FINAL"
