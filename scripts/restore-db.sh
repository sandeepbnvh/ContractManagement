#!/usr/bin/env bash
set -euo pipefail

# Safe PostgreSQL restore script for ContractManagement.
# Always restore to a fresh/staging database first to verify row counts before cutover.
# Usage: TARGET_DATABASE_URL="postgres://..." ./scripts/restore-db.sh <backup.dump>

DUMP_FILE="${1:-}"
if [[ -z "$DUMP_FILE" || ! -f "$DUMP_FILE" ]]; then
  echo "Usage: TARGET_DATABASE_URL=... $0 <backup.dump>" >&2
  exit 1
fi

if [[ -z "${TARGET_DATABASE_URL:-}" ]]; then
  echo "ERROR: TARGET_DATABASE_URL is not set." >&2
  exit 1
fi

if [[ -f "${DUMP_FILE}.sha256" ]]; then
  echo "Verifying SHA-256 checksum..."
  (sha256sum -c "${DUMP_FILE}.sha256" 2>/dev/null || shasum -a 256 -c "${DUMP_FILE}.sha256")
fi

echo "Restoring ${DUMP_FILE} into TARGET_DATABASE_URL..."
pg_restore --clean --if-exists --no-owner --no-privileges --dbname="$TARGET_DATABASE_URL" "$DUMP_FILE"
echo "Restore complete. Verify table row counts before routing production traffic."
