#!/usr/bin/env bash
set -euo pipefail

# DocuCall AI restore script: restores MongoDB dump + private storage archive.
# Usage: MONGODB_URI="..." ./scripts/restore.sh <backup-dir> [storage-parent-dir]

if [ "$#" -lt 1 ]; then
  echo "Usage: MONGODB_URI=\"...\" $0 <backup-dir> [storage-parent-dir]" >&2
  exit 1
fi

if [ -z "${MONGODB_URI:-}" ]; then
  echo "ERROR: MONGODB_URI is required" >&2
  exit 1
fi

BACKUP_PATH="$1"
STORAGE_PARENT="${2:-.}"

if [ ! -d "${BACKUP_PATH}/mongo" ]; then
  echo "ERROR: Missing MongoDB dump directory: ${BACKUP_PATH}/mongo" >&2
  exit 1
fi

if [ ! -f "${BACKUP_PATH}/storage.tar.gz" ]; then
  echo "ERROR: Missing storage archive: ${BACKUP_PATH}/storage.tar.gz" >&2
  exit 1
fi

echo "Restoring MongoDB from ${BACKUP_PATH}/mongo..."
mongorestore --uri="${MONGODB_URI}" --drop "${BACKUP_PATH}/mongo" --quiet

echo "Restoring storage archive into ${STORAGE_PARENT}..."
mkdir -p "${STORAGE_PARENT}"
tar -xzf "${BACKUP_PATH}/storage.tar.gz" -C "${STORAGE_PARENT}"

echo "Restore completed from ${BACKUP_PATH}"
