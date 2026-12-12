#!/usr/bin/env bash
set -euo pipefail

rm -rf _site_kasse
mkdir -p _site_kasse/icons

cp -r kasse/. _site_kasse/
cp sportschuetzen-website/frontend/js/app-urls.js _site_kasse/app-urls.js
cp apple-touch-icon.png _site_kasse/apple-touch-icon.png
cp icons/icon-192.png icons/icon-512.png _site_kasse/icons/

if [ -f kasse/_headers ]; then
  cp kasse/_headers _site_kasse/_headers
fi

# Entferne Test-, Doku-, Backup- und lokale Hilfsdateien aus dem öffentlichen Kassen-Artefakt
rm -f _site_kasse/test-twint.html
rm -f _site_kasse/*.bat _site_kasse/*.ps1 _site_kasse/*.md
find _site_kasse -name "*.bak*" -type f -delete
