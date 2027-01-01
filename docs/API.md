# VOXORA HTTP API Reference

All JSON API responses follow a consistent envelope:
- Success: `{ "data": <payload>, "meta": { "requestId": "<uuid>" } }`
- Error: `{ "error": { "code": "<CODE>", "message": "<safe-message>", "details": [] }, "meta": { "requestId": "<uuid>" } }`

State-changing requests (`POST`, `PATCH`, `DELETE`) require a valid CSRF token (`X-CSRF-Token` header or `_csrf` form field) matching the `voxora.csrf` cookie, except `/internal/v1/*` (Bearer token) and `/webhooks/livekit` (LiveKit webhook signature).

---

## 1. Health & Readiness

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/healthz` | None | Liveness probe (`200 { status: "ok" }`) |
| `GET` | `/readyz` | None | MongoDB Atlas readiness (`200` up / `503` down) |
| `GET` | `/health/redis` | None | Upstash Redis health (`200` up or disabled / `503` down) |

---

## 2. Authentication (`/api/v1/auth`)

| Method | Path | Auth | Rate Limit | Description |
|---|---|---|---|---|
| `GET` | `/api/v1/auth/csrf` | None | — | Issues/returns `{ csrfToken }` and sets `voxora.csrf` |
| `POST` | `/api/v1/auth/otp/request` | CSRF | Email (`5/15m`) | Sends 6-digit registration OTP |
| `POST` | `/api/v1/auth/otp/verify` | CSRF | OTP Verify (`10/15m`) | Verifies registration OTP |
| `POST` | `/api/v1/auth/otp/change-email` | CSRF | — | Clears pending registration OTP state |
| `POST` | `/api/v1/auth/register` | CSRF | Login (`10/15m`) | Creates `user` account and sets `voxora.at` + `voxora.rt` |
| `POST` | `/api/v1/auth/verify-email/resend` | JWT + CSRF | Email (`5/15m`) | Resends verification OTP for signed-in user |
| `POST` | `/api/v1/auth/verify-email/confirm` | JWT + CSRF | OTP Verify (`10/15m`) | Confirms email OTP for signed-in user |
| `POST` | `/api/v1/auth/forgot-password` | CSRF | Email (`5/15m`) | Sends legacy password-reset link (if email configured) |
| `POST` | `/api/v1/auth/reset-password` | CSRF | Email (`5/15m`) | Resets password using link token & revokes refresh tokens |
| `POST` | `/api/v1/auth/password-reset/otp/request` | CSRF | Email (`5/15m`) | Sends 6-digit password-reset OTP |
| `POST` | `/api/v1/auth/password-reset/otp/verify` | CSRF | OTP Verify (`10/15m`) | Verifies reset OTP and issues reset grant |
| `POST` | `/api/v1/auth/password-reset/complete` | CSRF | Login (`10/15m`) | Resets password and revokes all active refresh tokens |
| `POST` | `/api/v1/auth/password-reset/change-email` | CSRF | — | Clears pending password-reset OTP state |
| `POST` | `/api/v1/auth/login` | CSRF | Login (`10/15m`) | Authenticates user and sets `voxora.at` + `voxora.rt` |
| `POST` | `/api/v1/auth/refresh` | CSRF + `voxora.rt` | — | Rotates refresh token and issues new `voxora.at` (`401 TOKEN_REUSE` on replay) |
| `POST` | `/api/v1/auth/logout` | JWT + CSRF | — | Revokes refresh token and clears auth cookies (`204`) |
| `GET` | `/api/v1/auth/me` | JWT | — | Returns current authenticated user profile |
| `PATCH` | `/api/v1/auth/profile` | JWT + CSRF | — | Updates current user's `name` |

---

## 3. Documents (`/api/v1/documents`)

All endpoints require `requireAuthApi` (JWT) and enforce `userId` ownership.

| Method | Path | Auth | Rate Limit | Description |
|---|---|---|---|---|
| `POST` | `/api/v1/documents` | JWT + CSRF | Upload (`20/1h`) | Multipart `file` upload (PDF, DOCX, TXT) -> `202` |
| `GET` | `/api/v1/documents` | JWT | — | Paginated list (`page`, `limit`, `status`, `q`, `sort`) |
| `GET` | `/api/v1/documents/:id` | JWT | — | Document details + preview |
| `GET` | `/api/v1/documents/:id/download` | JWT | — | Signed Cloudinary download URL or local file stream |
| `GET` | `/api/v1/documents/:id/status` | JWT | — | Processing status (`queued`, `processing`, `ready`, `failed`) |
| `POST` | `/api/v1/documents/:id/reprocess` | JWT + CSRF | — | Re-queues document for extraction/embedding (`202`) |
| `DELETE` | `/api/v1/documents/:id` | JWT + CSRF | — | Deletes document, chunks, and storage asset (`204`) |

---

## 4. Knowledge & RAG (`/api/v1/knowledge`)

| Method | Path | Auth | Rate Limit | Description |
|---|---|---|---|---|
| `POST` | `/api/v1/knowledge/search` | JWT + CSRF | AI Search (`30/15m`) | Scoped vector search (`query`, `documentIds` 1–5, `topK` 1–20) |
| `GET` | `/api/v1/knowledge/documents/:id/chunks` | JWT | — | Paginated active-version chunks (`page`, `limit`) |

---

## 5. Voice Sessions (`/api/v1/sessions`)

| Method | Path | Auth | Rate Limit | Description |
|---|---|---|---|---|
| `POST` | `/api/v1/sessions` | JWT + CSRF | Session (`10/1h`) | Creates session (`documentIds` 1–5, `language`) & mints LiveKit token |
| `POST` | `/api/v1/sessions/:sessionId/token` | JWT + CSRF | Token (`30/1h`) | Issues rejoin LiveKit token for open session |
| `POST` | `/api/v1/sessions/:sessionId/end` | JWT + CSRF | — | Closes session and deletes LiveKit room |
| `GET` | `/api/v1/sessions` | JWT | — | Paginated session history (`page`, `limit`, `status`, `from`, `to`, `sort`) |
| `GET` | `/api/v1/sessions/:sessionId` | JWT | — | Session detail & document snapshot |
| `GET` | `/api/v1/sessions/:sessionId/messages` | JWT | — | Paginated conversation transcript (`page`, `limit`) |
| `DELETE` | `/api/v1/sessions/:sessionId` | JWT + CSRF | — | Deletes session, messages, and events (`204`) |

---

## 6. Internal Agent API (`/internal/v1`) & Webhooks

Protected by `Authorization: Bearer <INTERNAL_API_TOKEN>` (timing-safe comparison):
- `GET /internal/v1/ping`
- `GET /internal/v1/sessions/:sessionId`
- `POST /internal/v1/sessions/:sessionId/agent-joined`
- `POST /internal/v1/sessions/:sessionId/activate`
- `POST /internal/v1/sessions/:sessionId/search` (strict schema: `{ query, topK }`)
- `POST /internal/v1/sessions/:sessionId/messages`
- `POST /internal/v1/sessions/:sessionId/events`

Webhooks:
- `POST /webhooks/livekit` (raw body verified via LiveKit `WebhookReceiver`).
