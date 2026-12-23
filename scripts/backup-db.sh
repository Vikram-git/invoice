#!/usr/bin/env sh
set -eu

BACKUP_DIR="${BACKUP_DIR:-/backups}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-30}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT_FILE="${BACKUP_DIR}/exlathena_invoice_${TIMESTAMP}.dump"

mkdir -p "${BACKUP_DIR}"

echo "[backup] Starting PostgreSQL custom-format dump -> ${OUT_FILE}"
pg_dump --format=custom --compress=9 --no-owner --no-privileges --file="${OUT_FILE}" "${PGDATABASE:-exlathena_invoice}"

find "${BACKUP_DIR}" -name "exlathena_invoice_*.dump" -type f -mtime +"${RETENTION_DAYS}" -delete
echo "[backup] Completed ${OUT_FILE}"
