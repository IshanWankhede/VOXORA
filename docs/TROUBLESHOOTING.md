# Troubleshooting

## 1. Uploaded Documents Stay Stuck in `queued`
- **Cause:** No ingestion worker (`npm run start:worker`) is running against the same MongoDB Atlas `MONGODB_URI` used by the web app.
- **Fix:** Start `npm run start:worker` locally (or on a persistent host) with the same `MONGODB_URI`, `CLOUDINARY_*`, and `GEMINI_API_KEY`. Queued documents are picked up automatically in `createdAt` order.

## 2. `"Network error during upload"` or CSP Blocked Upload
- **Cause:** Direct browser upload to `https://api.cloudinary.com` was blocked by `connect-src` CSP, or Cloudinary credentials are missing.
- **Fix:** Ensure `STORAGE_PROVIDER=cloudinary` is set on the web server so [src/app.js](file:///d:/Codes/Projects/VOXORA/src/app.js) includes `https://api.cloudinary.com` in `connect-src`.

## 3. Ready Document Missing in Voice Assistant Selector (`/voice`)
- **Cause:** Stale browser-cached `/voice` HTML or logged in under a different user account.
- **Fix:** Hard-refresh `/voice` (`GET /voice` now sends `Cache-Control: no-store` and dynamically fetches `GET /api/v1/documents?status=ready&limit=100` on load and `pageshow`). Confirm the document status is `ready` under the same user account.

## 4. `search_documents` Returns No Results (`found: false`)
- **Cause:** Missing or unqueryable Atlas Vector Search index `chunk_vector_index`, or `EMBEDDING_DIMS` mismatch.
- **Fix:** Run `npm run db:vector-index` and verify `chunk_vector_index` is `queryable: true` on `voxora.documentchunks` with `numDimensions: 768`.

## 5. Voice Session Connects but Agent Never Joins
- **Cause:** `npm run start:agent` is not running, `AGENT_NAME` does not match (`VOXORA-agent`), or `WEB_INTERNAL_URL` / `INTERNAL_API_TOKEN` is unreachable from the agent process.
- **Fix:** Verify the agent logs `"registered worker"` with LiveKit Cloud and can reach `${WEB_INTERNAL_URL}/internal/v1/ping`.
