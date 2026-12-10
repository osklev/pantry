#!/usr/bin/env bash
# Redraws the app icons from icons/*.svg (needs rsvg-convert). public/favicon.svg is drawn by hand (simpler, for tab size).
# Home-screen icons are full-bleed squares on purpose: the phone rounds the corners itself.
set -euo pipefail
cd "$(dirname "$0")/.."
for s in 180 192 512; do
  rsvg-convert -w $s -h $s -b '#3d5f94' icons/app-icon.svg -o public/icon-$s.png
done
rsvg-convert -w 512 -h 512 -b '#3d5f94' icons/app-icon-maskable.svg -o public/icon-512-maskable.png
echo "Icons written to public/"
