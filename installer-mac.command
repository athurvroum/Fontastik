#!/bin/bash
set -e
cd "$(dirname "$0")"

echo "========================================================"
echo "  Installation de FontMaker OTF v3.0 pour Illustrator"
echo "========================================================"
echo ""

for ver in 9 10 11 12 13; do
  defaults write com.adobe.CSXS.$ver PlayerDebugMode 1
done
killall cfprefsd 2>/dev/null || true
echo "[OK] Mode developpeur CEP (PlayerDebugMode) active."

TARGET_BASE="$HOME/Library/Application Support/Adobe/CEP/extensions"
EXT_ID="com.custom.fontmaker"

mkdir -p "$TARGET_BASE"
rm -rf "$TARGET_BASE/$EXT_ID"
cp -R "./$EXT_ID" "$TARGET_BASE/$EXT_ID"
xattr -cr "$TARGET_BASE/$EXT_ID" 2>/dev/null || true

echo "[OK] FontMaker OTF v3.0 installe dans :"
echo "     $TARGET_BASE/$EXT_ID"
echo ""
echo "TERMINE ! Fermez puis relancez Adobe Illustrator."
echo "Menu : Fenetre > Extensions > FontMaker OTF"
echo "========================================================"
read -r -p "Appuyez sur Entree pour fermer..."
