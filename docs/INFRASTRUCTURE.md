# Infrastructure Services

VOXORA integrates four managed external services alongside the Express web server and LiveKit agent worker.

## 1. MongoDB Atlas
- **Role:** Primary persistent database (`voxora`) and vector retrieval engine (`chunk_vector_index` on `documentchunks`).
- **Connection:** Managed by [src/config/db.js](../src/config/db.js) with `sanitizeFilter: true`, `SERVER_SELECTION_TIMEOUT_MS = 5000`, and fail-fast startup (no silent fallback to local MongoDB).
- **Health Checks:** `GET /readyz` and `npm run db:health` ([scripts/db-health.js](../scripts/db-health.js)).

## 2. Upstash Redis
- **Role:** Distributed rate limiting and short-lived, user-isolated caching.
- **Client:** Singleton REST client in [src/config/redis.js](../src/config/redis.js) using `@upstash/redis` (`UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`).
- **Implemented Features:**
  - **Distributed Rate Limiting ([src/middleware/rateLimit.js](../src/middleware/rateLimit.js)):** Atomic Lua `INCR` + `PEXPIRE`/`PTTL` across login, OTP send/verify, forgot-password, document uploads, AI knowledge search, voice session creation, and LiveKit token issuance.
  - **Temporary Caching ([src/services/cacheService.js](../src/services/cacheService.js)):**
    - Dashboard analytics (`voxora:cache:analytics:user:<userId>`, `60s` TTL), invalidated on document upload/ingestion/delete and voice session create/end.
    - Scoped retrieval hits (`voxora:cache:retrieval:user:<userId>:docs:<id@v>:q:<hash>:k:<topK>`, `120s` TTL).
- **Failure Handling:** Redis operations (`safeGet`, `safeSet`, `safeDel`, rate-limit `increment`) fail open with sanitized warning logs so a transient Redis outage does not bring down the web server or leak credentials.
- **Health Checks:** `GET /health/redis` and `npm run redis:health` ([scripts/redis-health.js](../scripts/redis-health.js)).

## 3. Cloudinary
- **Role:** Persistent cloud document storage ([src/adapters/storage/cloudinaryStorage.js](../src/adapters/storage/cloudinaryStorage.js)) for serverless/multi-instance deployments (`STORAGE_PROVIDER=cloudinary`).
- **Security:** Uploads validated files as `resource_type: 'raw'`, `type: 'private'` with random UUID `public_id`s under `CLOUDINARY_FOLDER` (`voxora/documents`). Downloads use short-lived signed private URLs (`GET /api/v1/documents/:id/download`) after verifying `userId` ownership.
- **Ingestion:** `ingestionWorker.js` materializes private assets into a temporary file for extraction and deletes the temp file in a `finally` block.

## 4. LiveKit
- **Role:** Real-time WebRTC audio transport and explicit agent dispatch (`RoomAgentDispatch`).
- **Isolation:** LiveKit access tokens ([src/services/tokenService.js](../src/services/tokenService.js)) are separate from application JWTs, scoped to a single `roomName`, `participantIdentity`, and `sessionId` metadata, and never stored in the database.
