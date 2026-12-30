#!/usr/bin/env bash
# 在 Mac 上生成 IPA：
#   bash build-ipa.sh                  # 生成 ad-hoc 签名 IPA（需 AltStore/Sideloadly 重签后安装）
#   bash build-ipa.sh YOUR_TEAM_ID     # 传入 Apple Developer Team ID 走正式签名
set -e
cd "$(dirname "$0")"
TEAM="${1:-}"
CFGS=""
if [ -n "$TEAM" ]; then CFGS="DEVELOPMENT_TEAM=$TEAM"; fi

echo "[1/3] 编译..."
xcodebuild -project WordGlow.xcodeproj -scheme WordGlow \
  -configuration Release -sdk iphoneos -derivedDataPath build \
  $CFGS CODE_SIGNING_ALLOWED=NO build

echo "[2/3] ad-hoc 签名..."
APP="build/Build/Products/Release-iphoneos/WordGlow.app"
codesign --force --deep --sign - --entitlements WordGlow/Entitlements.plist "$APP"
rm -rf Payload WordGlow.ipa
mkdir -p Payload
cp -R "$APP" Payload/

echo "[3/3] 打包 IPA..."
python3 - <<'PY'
import os, zipfile
with zipfile.ZipFile('WordGlow.ipa', 'w', zipfile.ZIP_DEFLATED) as z:
    for root, _, files in os.walk('Payload'):
        for f in files:
            p = os.path.join(root, f)
            z.write(p, p)
PY
ls -lh WordGlow.ipa
echo "提示：ad-hoc IPA 需重签后安装；如需直接安装，请在 Xcode 中选 Team 后 Archive 导出，或配置 GitHub Secrets。"
