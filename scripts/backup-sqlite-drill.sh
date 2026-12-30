#!/usr/bin/env bash
set -euo pipefail

# Non-destructive SQLite backup & restore verification drill.
# Usage: ./scripts/backup-sqlite-drill.sh <source.sqlite> [backup_dir] [restore_target.sqlite]

SRC_DB="${1:-}"
OUT_DIR="${2:-./backups}"
RESTORE_DB="${3:-${OUT_DIR}/restored_verify.sqlite}"

if [[ -z "$SRC_DB" || ! -f "$SRC_DB" ]]; then
  echo "Usage: $0 <source.sqlite> [backup_dir] [restore_target.sqlite]" >&2
  exit 1
fi

mkdir -p "$OUT_DIR"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
BACKUP_FILE="${OUT_DIR}/sqlite_${STAMP}.sqlite"

sqlite3 "$SRC_DB" ".backup '${BACKUP_FILE}'"
sha256sum "$BACKUP_FILE" > "${BACKUP_FILE}.sha256" 2>/dev/null || shasum -a 256 "$BACKUP_FILE" > "${BACKUP_FILE}.sha256"

(sha256sum -c "${BACKUP_FILE}.sha256" 2>/dev/null || shasum -a 256 -c "${BACKUP_FILE}.sha256")
rm -f "$RESTORE_DB"
sqlite3 "$BACKUP_FILE" ".backup '${RESTORE_DB}'"

INTEGRITY="$(sqlite3 "$RESTORE_DB" "PRAGMA integrity_check;")"
if [[ "$INTEGRITY" != "ok" ]]; then
  echo "ERROR: Restored SQLite integrity_check failed: ${INTEGRITY}" >&2
  exit 1
fi

echo "Restore drill verified: ${BACKUP_FILE} -> ${RESTORE_DB} (integrity_check=ok)"
