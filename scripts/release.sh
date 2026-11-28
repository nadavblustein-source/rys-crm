#!/bin/sh
# Stamp a new version so installed apps and phones pick up changes: run before every commit that changes the app.
cd "$(dirname "$0")/.." || exit 1
V=$(date +%s)
sed -i -E "s#(href|src)=\"(app\.css|config\.js|admin\.js|app\.js)(\?v=[0-9]+)?\"#\1=\"\2?v=$V\"#g" index.html
printf '{"v":"%s"}\n' "$V" > version.json
echo "version $V"
