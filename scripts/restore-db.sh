#!/usr/bin/env sh
set -eu

if [ "$#" -lt 1 ]; then
  echo "Usage: $0 <path-to-backup.dump>"
  exit 1
fi

DUMP_FILE="$1"
if [ ! -f "${DUMP_FILE}" ]; then
  echo "Error: dump file not found: ${DUMP_FILE}"
  exit 1
fi

echo "[restore] Restoring ${DUMP_FILE} into ${PGDATABASE:-exlathena_invoice}..."
pg_restore --clean --if-exists --no-owner --no-privileges --dbname="${PGDATABASE:-exlathena_invoice}" "${DUMP_FILE}"
echo "[restore] Restore succeeded."
