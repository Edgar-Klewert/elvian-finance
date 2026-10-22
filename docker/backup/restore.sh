#!/bin/sh
# Uso: docker compose exec backup sh /scripts/restore.sh /backups/daily/pfh-AAAA-MM-DD.dump
set -eu
[ $# -eq 1 ] || { echo "Informe o arquivo .dump"; exit 1; }
echo "ATENÇÃO: isto substitui os dados atuais do banco $PGDATABASE. Digite RESTAURAR para continuar:"
read -r CONFIRM
[ "$CONFIRM" = "RESTAURAR" ] || { echo "Cancelado."; exit 1; }
pg_restore --clean --if-exists --no-owner -d "$PGDATABASE" "$1"
echo "Restauração concluída."
