#!/bin/sh
# Перед выпуском: ставит новую версию в js/app.js и version.json, чтобы у всех появилась полоска «Вышло обновление».
set -e
cd "$(dirname "$0")/.."
V="$(date -u +%Y-%m-%d.%H%M%S)"
sed -i "s/^const APP_VERSION = \".*\";/const APP_VERSION = \"$V\";/" js/app.js
printf '{ "version": "%s" }\n' "$V" > version.json
# ?v=... у скриптов и стилей: Safari иначе может отдавать старые файлы из кэша
sed -i -E "s#(css/style\.css|config\.js|js/app\.js)(\?v=[^\"]*)?\"#\1?v=$V\"#g" index.html
sed -i -E "s#\"\./nutrition\.js(\?v=[^\"]*)?\"#\"./nutrition.js?v=$V\"#" js/app.js
echo "$V"
