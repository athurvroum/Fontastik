#!/bin/bash
TARGET="$HOME/Library/Application Support/Adobe/CEP/extensions/com.custom.fontmaker"
if [ -d "$TARGET" ]; then
  rm -rf "$TARGET"
  echo "[OK] FontMaker OTF a ete desinstalle."
else
  echo "[INFO] Aucune installation trouvee dans $TARGET"
fi
read -r -p "Appuyez sur Entree pour fermer..."
