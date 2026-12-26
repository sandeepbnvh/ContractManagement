#!/usr/bin/env bash
set -euo pipefail

# Non-destructive PostgreSQL backup script for ContractManagement.
# Usage: DATABASE_URL="postgres://..." ./scripts/backup-db.sh [output_dir]

OUT_DIR="${1:-./backups}"
mkdir -p "$OUT_DIR"

if [[ -z "${DATABASE_URL:-}" ]]; then
  echo "ERROR: DATABASE_URL is not set." >&2
  exit 1
fi

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT_FILE="${OUT_DIR}/contractmanagement_${STAMP}.dump"

echo "Creating compressed custom-format backup at ${OUT_FILE}..."
pg_dump --format=custom --no-owner --no-privileges --dbname="$DATABASE_URL" --file="$OUT_FILE"

if [[ ! -s "$OUT_FILE" ]]; then
  echo "ERROR: Backup file is empty." >&2
  exit 1
fi

sha256sum "$OUT_FILE" > "${OUT_FILE}.sha256" 2>/dev/null || shasum -a 256 "$OUT_FILE" > "${OUT_FILE}.sha256"
echo "Backup complete: ${OUT_FILE}"
