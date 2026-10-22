#!/bin/sh
set -e
echo "Aplicando migrations..."
npx prisma migrate deploy
exec node server.js
