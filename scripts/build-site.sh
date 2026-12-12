#!/usr/bin/env bash
set -euo pipefail

rm -rf _site
mkdir -p _site

cp index.html app.js style.css manifest.json _site/
if [ -f _headers ]; then
  cp _headers _site/
fi
cp OneSignalSDKWorker.js OneSignalSDKUpdaterWorker.js _site/
cp apple-touch-icon.png apple-touch-icon-precomposed.png sportschuetzen-muhen-intro.webm _site/
cp -r icons app sportschuetzen-website vorstand kasse _site/

# Entferne Test-, Doku-, Backup- und lokale CLI-Hilfsdateien aus dem öffentlichen Web-Artefakt (SEC-030 / SEC-043)
rm -f _site/kasse/test-twint.html
rm -f _site/kasse/_headers
mkdir -p _site/kasse/icons
cp sportschuetzen-website/frontend/js/app-urls.js _site/kasse/app-urls.js
cp apple-touch-icon.png _site/kasse/apple-touch-icon.png
cp icons/icon-192.png icons/icon-512.png _site/kasse/icons/
rm -rf _site/sportschuetzen-website/frontend/docs
rm -rf _site/sportschuetzen-website/assets
rm -f _site/sportschuetzen-website/*.js
rm -f _site/sportschuetzen-website/*.bat
rm -f _site/sportschuetzen-website/*.ps1
rm -f _site/sportschuetzen-website/*.md
rm -f _site/sportschuetzen-website/*.pdf
rm -f _site/vorstand/*.md
rm -f _site/vorstand/js/manager/manager-touch-legacy.js
rm -f _site/vorstand/js/{buchhaltung,gv,inventar,jahresbeitrag,jahresmeisterschaft,mitglieder,rechnungen,umfragen,vermietung}.js
find _site -name "*.bak*" -type f -delete
