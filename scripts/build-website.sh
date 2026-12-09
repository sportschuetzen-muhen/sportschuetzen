#!/usr/bin/env bash
set -euo pipefail

rm -rf _site_website
mkdir -p _site_website

cp -r sportschuetzen-website/frontend/. _site_website/
if [ -f _headers ]; then
  cp _headers _site_website/_headers
fi

# Entferne Doku-, Backup- und lokale Hilfsdateien aus dem öffentlichen Website-Artefakt
rm -rf _site_website/docs
rm -f _site_website/*.bat _site_website/*.ps1 _site_website/*.md
find _site_website -name "*.bak*" -type f -delete
