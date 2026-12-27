#!/bin/sh
set -eu

node /app/scripts/migrate.mjs
exec node /app/node_modules/next/dist/bin/next start -H 0.0.0.0 -p "${PORT:-3000}"
