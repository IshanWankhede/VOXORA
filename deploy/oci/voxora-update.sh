#!/usr/bin/env bash
set -euo pipefail

# Prevent overlapping executions (timer + manual run)
exec 9>/run/voxora-update.lock
if ! flock -n 9; then
  echo "Another voxora-update run is already in progress; exiting."
  exit 0
fi

COMPOSE_FILE="/opt/voxora/docker-compose.oci.yml"
GHCR_OWNER="${GHCR_OWNER:-ishanwankhede}"
IMAGE_REPO="ghcr.io/${GHCR_OWNER}/voxora"
TARGET_TAG="${IMAGE_TAG:-arm64-latest}"
STATE_FILE="/opt/voxora/.current-image-id"
PREV_STATE_FILE="/opt/voxora/.previous-image-id"

export GHCR_OWNER
export IMAGE_TAG="${TARGET_TAG}"

# Preserve the currently running image ID before pulling (aborts safely if pull fails)
OLD_ID=""
if [[ -f "${STATE_FILE}" ]]; then
  OLD_ID="$(cat "${STATE_FILE}")"
fi

docker compose -f "${COMPOSE_FILE}" pull worker agent
NEW_ID="$(docker image inspect --format '{{.Id}}' "${IMAGE_REPO}:${TARGET_TAG}")"

if [[ "${NEW_ID}" != "${OLD_ID}" ]]; then
  if [[ -n "${OLD_ID}" ]]; then
    echo "${OLD_ID}" > "${PREV_STATE_FILE}"
    docker tag "${OLD_ID}" "${IMAGE_REPO}:rollback" >/dev/null 2>&1 || true
  fi

  if ! docker compose -f "${COMPOSE_FILE}" up -d --remove-orphans worker agent; then
    echo "Update failed; rolling back to previous image (${OLD_ID:-none})" >&2
    if [[ -n "${OLD_ID}" ]]; then
      docker tag "${OLD_ID}" "${IMAGE_REPO}:${TARGET_TAG}" >/dev/null 2>&1 || true
      docker compose -f "${COMPOSE_FILE}" up -d --remove-orphans worker agent || true
    fi
    exit 1
  fi

  echo "${NEW_ID}" > "${STATE_FILE}"
  docker image prune -f --filter "until=72h" >/dev/null 2>&1 || true
fi
