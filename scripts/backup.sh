#!/usr/bin/env bash
set -euo pipefail

# DocuCall AI backup script: MongoDB dump + private storage archive.
# Required env: MONGODB_URI
# Optional env: STORAGE_DIR (default ./storage), BACKUP_DIR (default ./backups)

umask 077

if [ -z "${MONGODB_URI:-}" ]; then
  echo "ERROR: MONGODB_URI is required" >&2
  exit 1
fi

STORAGE_DIR="${STORAGE_DIR:-./storage}"
BACKUP_DIR="${BACKUP_DIR:-./backups}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
DEST="${BACKUP_DIR}/${TIMESTAMP}"

mkdir -p "${DEST}"

echo "Creating MongoDB dump in ${DEST}/mongo..."
mongodump --uri="${MONGODB_URI}" --out="${DEST}/mongo" --quiet

echo "Archiving private storage directory ${STORAGE_DIR}..."
tar -czf "${DEST}/storage.tar.gz" -C "$(dirname "${STORAGE_DIR}")" "$(basename "${STORAGE_DIR}")"

echo "Backup completed: ${DEST}"
