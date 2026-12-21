#!/usr/bin/env bash
set -euo pipefail

DB_URL="${DATABASE_URL:-postgresql://localhost:5432/cardamom_market_api}"
BACKUP_DIR="${BACKUP_DIR:-./backups}"
mkdir -p "$BACKUP_DIR"

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT_FILE="${BACKUP_DIR}/cardamom_market_api_${STAMP}.sql.gz"

echo "Creating backup: ${OUT_FILE}"
pg_dump --no-owner --no-privileges "$DB_URL" | gzip > "$OUT_FILE"
echo "Backup complete: $(du -h "$OUT_FILE" | cut -f1)"
