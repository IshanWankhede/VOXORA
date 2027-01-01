# API Reference

All JSON API endpoints return `{ data, meta: { requestId, ... } }` on success and `{ error: { code, message, details? }, meta: { requestId } }` on error. State-changing browser endpoints require `X-CSRF-Token` matching the `voxora.csrf` cookie.

## Health & Readiness ([src/routes/index.js](file:///d:/Codes/Projects/VOXORA/src/routes/index.js))

| Method | Endpoint | Auth | Response |
|---|---|---|---|
| `GET` | `/healthz` | Public | `200 { status: "ok" }` |
| `GET` | `/readyz` | Public | `200 { status: "ok", checks: { mongo } }` or `503` if MongoDB is disconnected |
| `GET` | `/health/redis` | Public | `200 { status: "ok", checks: { redis } }` or `503` if Redis is down |

## Authentication ([src/routes/api/auth.js](file:///d:/Codes/Projects/VOXORA/src/routes/api/auth.js))

| Method | Endpoint | Auth / CSRF / Limit | Purpose |
|---|---|---|---|
| `GET` | `/api/v1/auth/csrf` | Public | Issues `voxora.csrf` cookie + returns `{ csrfToken }` |
| `POST` | `/api/v1/auth/otp/request` | Public + CSRF + Email Limiter | Sends 6-digit registration OTP |
| `POST` | `/api/v1/auth/otp/verify` | Public + CSRF + OTP Limiter | Verifies registration OTP (`{ email, otp }`) |
| `POST` | `/api/v1/auth/otp/change-email` | Public + CSRF | Clears `voxora.otp` state to change email |
| `POST` | `/api/v1/auth/register` | Public + CSRF + Login Limiter | Creates `user` account + sets JWT cookies |
| `POST` | `/api/v1/auth/login` | Public + CSRF + Login Limiter | Authenticates user, locks after 5 failures (`423`) |
| `POST` | `/api/v1/auth/refresh` | Refresh Cookie + CSRF | Rotates `voxora.rt`, issues new `voxora.at` + `csrfToken` |
| `POST` | `/api/v1/auth/logout` | `requireAuthApi` + CSRF | Revokes refresh token & clears cookies |
| `GET` | `/api/v1/auth/me` | `requireAuthApi` | Returns current user profile |
| `PATCH` | `/api/v1/auth/profile` | `requireAuthApi` + CSRF | Updates `name` |
| `POST` | `/api/v1/auth/verify-email/resend` | `requireAuthApi` + CSRF + Email Limiter | Resends verification OTP |
| `POST` | `/api/v1/auth/verify-email/confirm` | `requireAuthApi` + CSRF + OTP Limiter | Confirms 6-digit verification OTP |
| `POST` | `/api/v1/auth/forgot-password` | Public + CSRF + Email Limiter | Legacy/token reset request |
| `POST` | `/api/v1/auth/reset-password` | Public + CSRF + Email Limiter | Token-based password reset |
| `POST` | `/api/v1/auth/password-reset/otp/request` | Public + CSRF + Email Limiter | Sends password-reset OTP |
| `POST` | `/api/v1/auth/password-reset/otp/verify` | Public + CSRF + OTP Limiter | Verifies password-reset OTP |
| `POST` | `/api/v1/auth/password-reset/complete` | Public + CSRF + Login Limiter | Sets new password & revokes all refresh tokens |
| `POST` | `/api/v1/auth/password-reset/change-email` | Public + CSRF | Clears reset OTP email state |

## Documents ([src/routes/api/documents.js](file:///d:/Codes/Projects/VOXORA/src/routes/api/documents.js))

All routes require `requireAuthApi` and scope queries to `userId: req.adminId`.

| Method | Endpoint | CSRF / Limit | Request | Response / Errors |
|---|---|---|---|---|
| `POST` | `/api/v1/documents/upload-signature` | CSRF + Upload Limiter | `{ originalName, mimeType?, sizeBytes }` | `200 { mode: "direct", uploadUrl, fields, storageKey, uploadToken, expiresAt }` or `{ mode: "proxy" }` (`413`, `415`) |
| `POST` | `/api/v1/documents/complete-upload` | CSRF + Upload Limiter | `{ uploadToken, storageKey, originalName, mimeType, sizeBytes }` | `202` queued document (`400`, `403`, `409`, `415`) |
| `POST` | `/api/v1/documents` | CSRF + Upload Limiter | `multipart/form-data` (`file`) | `202` queued document (dev/local Multer path) |
| `GET` | `/api/v1/documents` | — | `?page&limit&status&q&sort` | `200 { data: [...], meta: { pagination } }` |
| `GET` | `/api/v1/documents/:id` | — | Path `id` | `200` document summary + preview (`404`) |
| `GET` | `/api/v1/documents/:id/download` | — | Path `id` | `200` signed Cloudinary URL or local file stream |
| `GET` | `/api/v1/documents/:id/status` | — | Path `id` | `200 { status, stage, error }` |
| `POST` | `/api/v1/documents/:id/reprocess` | CSRF | Path `id` | `202` re-queued document (`409` if in open session) |
| `DELETE` | `/api/v1/documents/:id` | CSRF | Path `id` | `204` (`409` if in open session) |

## Knowledge & Vector Search ([src/routes/api/knowledge.js](file:///d:/Codes/Projects/VOXORA/src/routes/api/knowledge.js))

| Method | Endpoint | Auth / CSRF / Limit | Request | Response |
|---|---|---|---|---|
| `POST` | `/api/v1/knowledge/search` | `requireAuthApi` + CSRF + AI Limiter | `{ query, documentIds[1..5], topK }` | `200` ranked chunks with scores |
| `GET` | `/api/v1/knowledge/documents/:id/chunks` | `requireAuthApi` | `?page&limit` | `200` paginated chunks for active version |

## Voice Sessions ([src/routes/api/sessions.js](file:///d:/Codes/Projects/VOXORA/src/routes/api/sessions.js))

| Method | Endpoint | Auth / CSRF / Limit | Request | Response |
|---|---|---|---|---|
| `POST` | `/api/v1/sessions` | `requireAuthApi` + CSRF + 10/hr | `{ documentIds[1..5], language }` | `201` created `VoiceSession` (`409` if open session exists) |
| `POST` | `/api/v1/sessions/:sessionId/token` | `requireAuthApi` + CSRF + 30/hr | — | `200 { token, roomName, url, expiresInSeconds }` (`Cache-Control: no-store`) |
| `POST` | `/api/v1/sessions/:sessionId/end` | `requireAuthApi` + CSRF | — | `200` ended `VoiceSession` (idempotent) |
| `GET` | `/api/v1/sessions` | `requireAuthApi` | `?page&limit&status&from&to&sort` | `200` paginated sessions |
| `GET` | `/api/v1/sessions/:sessionId` | `requireAuthApi` | — | `200` session summary + `events` |
| `GET` | `/api/v1/sessions/:sessionId/messages` | `requireAuthApi` | `?page&limit` | `200` paginated `ConversationMessage`s |
| `DELETE` | `/api/v1/sessions/:sessionId` | `requireAuthApi` + CSRF | — | `204` |

## Internal Agent & Webhooks ([src/routes/internal.js](file:///d:/Codes/Projects/VOXORA/src/routes/internal.js), [src/routes/webhooks.js](file:///d:/Codes/Projects/VOXORA/src/routes/webhooks.js))

- **Webhooks:** `POST /webhooks/livekit` (mounted **before** `express.json()`, verified via `WebhookReceiver` signature).
- **Internal (`/internal/v1/*`):** Protected by `Authorization: Bearer <INTERNAL_API_TOKEN>` (timing-safe comparison).
  - `GET /internal/v1/ping`
  - `GET /internal/v1/sessions/:sessionId`
  - `POST /internal/v1/sessions/:sessionId/agent-joined` (`{ jobId, roomName }`)
  - `POST /internal/v1/sessions/:sessionId/activate` (`{ participantIdentity }`)
  - `POST /internal/v1/sessions/:sessionId/search` (`.strict()` `{ query, topK? }`)
  - `POST /internal/v1/sessions/:sessionId/messages` (`{ messages[1..50] }`)
  - `POST /internal/v1/sessions/:sessionId/events` (`{ eventId, type, occurredAt?, data? }` — accepts `language_changed`, `first_audio`, `error`, `ended`, `turn_telemetry`, max `4096` bytes)
