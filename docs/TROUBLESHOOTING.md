# Troubleshooting

Common issues when setting up or running VOXORA locally or in production.

## 1. Environment & Startup

### `Invalid environment configuration for: ...`
- **Cause:** `src/config/env.js` validates all environment variables at startup using Zod and fails fast if required values are missing or malformed (without printing secret values).
- **Fix:** Check `.env` against `.env.example`. In `NODE_ENV=production`, `MONGODB_URI`, `SESSION_SECRET` (min 16 chars), `GEMINI_API_KEY`, `GEMINI_LLM_MODEL`, `SARVAM_API_KEY`, and non-mock providers (`EMBEDDING_PROVIDER`, `LLM_PROVIDER`, `STT_PROVIDER`, `TTS_PROVIDER`) are strictly required.

### `Missing required agent environment variables`
- **Cause:** `agent/index.js` requires `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, and `INTERNAL_API_TOKEN` (min 32 chars).
- **Fix:** Ensure all four are set in `.env` (or `/etc/docucall/agent.env` in production).

## 2. MongoDB & Vector Search

### `/readyz` returns `503 SERVICE_UNAVAILABLE`
- **Cause:** MongoDB is unreachable or `MONGODB_URI` is incorrect.
- **Fix:** Verify MongoDB is running, network access/IP allowlist is configured (for Atlas), and `MONGODB_URI` starts with `mongodb://` or `mongodb+srv://`.

### Vector search returns no results or errors
- **Cause:** Using `VECTOR_STORE=atlas` without creating the `chunk_vector_index` vector search index, or using a local `mongod` that does not support `$vectorSearch`.
- **Fix:**
  - For local development without Atlas: set `VECTOR_STORE=memory` in `.env`.
  - For MongoDB Atlas: run `node scripts/create-vector-index.js` and wait for the index status to become Active.

## 3. Document Upload & Processing

### Document stuck in `queued` or `failed`
- **Cause:**
  - `EMPTY_DOCUMENT`: Scanned/image-only PDF with 0 extractable characters (OCR is not supported).
  - `ENCRYPTED_FILE`: Password-protected PDF.
  - `CORRUPT_FILE`: Malformed PDF/DOCX or ZIP-bomb limit exceeded (>50 MB uncompressed).
  - `SUSPECT_ENCODING`: Legacy non-Unicode Devanagari font in PDF; re-export as UTF-8 DOCX or Unicode PDF.
- **Fix:** Check document status/error in `/documents/:id`. Use `POST /api/v1/documents/:id/reprocess` after resolving provider issues.

## 4. LiveKit & Voice Sessions

### `VOICE_UNAVAILABLE` (503) or "Agent did not join"
- **Cause:** The LiveKit agent worker (`npm run dev:agent` / `npm run start:agent`) is offline, or `AGENT_NAME` mismatches between web and agent, or `WEB_INTERNAL_URL` / `INTERNAL_API_TOKEN` is misconfigured.
- **Fix:**
  1. Confirm LiveKit server is running (`livekit-server --dev` locally or LiveKit Cloud).
  2. Confirm `npm run dev:agent` is running and connected with the same `AGENT_NAME` (default `docucall-agent`).
  3. Verify `WEB_INTERNAL_URL` points to the reachable Express web server (e.g. `http://localhost:3000`) and `INTERNAL_API_TOKEN` matches on both processes.

### Microphone permission denied or unavailable
- **Cause:** Browser blocked microphone access, or app is accessed over plain `http://` on a non-localhost host.
- **Fix:** Browsers require HTTPS (or `http://localhost`) for `navigator.mediaDevices.getUserMedia`. Grant microphone permission in browser site settings and click **Retry**.

### Audio does not play (Autoplay blocked)
- **Cause:** Browser autoplay policy blocked remote WebRTC audio playback.
- **Fix:** Click the **Enable audio** button shown in the voice UI (`room.startAudio()`).

## 5. Authentication & CSRF

### `403 CSRF_INVALID` on API requests
- **Cause:** Missing or stale `X-CSRF-Token` header or `_csrf` form field.
- **Fix:** Fetch a fresh token from `GET /api/v1/auth/csrf` and include it in `X-CSRF-Token` alongside your session cookie.

### Locked out after failed logins
- **Cause:** 5 consecutive failed login attempts lock the admin account for 15 minutes.
- **Fix:** Wait 15 minutes or reset via MongoDB if locked out during local testing.
