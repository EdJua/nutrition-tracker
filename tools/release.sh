#!/bin/sh
# Перед выпуском: ставит новую версию в js/app.js и version.json, чтобы у всех появилась полоска «Вышло обновление».
set -e
cd "$(dirname "$0")/.."
V="$(date -u +%Y-%m-%d.%H%M)"
sed -i "s/^const APP_VERSION = \".*\";/const APP_VERSION = \"$V\";/" js/app.js
printf '{ "version": "%s" }\n' "$V" > version.json
echo "$V"
