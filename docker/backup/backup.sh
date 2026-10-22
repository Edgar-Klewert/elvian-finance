#!/bin/sh
# Backup diário do Postgres com retenção (7 diários, 4 semanais, 6 mensais).
# Etapa 6 adiciona criptografia dos arquivos (age) e teste automático de restauração.
set -eu
DIR=/backups
mkdir -p "$DIR/daily" "$DIR/weekly" "$DIR/monthly"
while true; do
  STAMP=$(date +%Y-%m-%d)
  FILE="$DIR/daily/pfh-$STAMP.dump"
  if [ ! -f "$FILE" ]; then
    pg_dump -Fc --no-owner -f "$FILE.tmp" && mv "$FILE.tmp" "$FILE"
    [ "$(date +%u)" = "7" ] && cp "$FILE" "$DIR/weekly/"
    [ "$(date +%d)" = "01" ] && cp "$FILE" "$DIR/monthly/"
    ls -1t "$DIR/daily"/*.dump 2>/dev/null | tail -n +8 | xargs -r rm -f
    ls -1t "$DIR/weekly"/*.dump 2>/dev/null | tail -n +5 | xargs -r rm -f
    ls -1t "$DIR/monthly"/*.dump 2>/dev/null | tail -n +7 | xargs -r rm -f
    echo "backup ok: $FILE"
  fi
  sleep 3600
done
