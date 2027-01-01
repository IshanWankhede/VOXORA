# Security Controls

| Area | Control |
|---|---|
| Authentication | Argon2id password hashing, short-lived `HttpOnly` JWT access cookies (`voxora.at`), SHA-256 hashed rotating refresh tokens (`voxora.rt`) in MongoDB Atlas |
| Token Theft / Replay | Refresh rotation + `familyId` reuse detection (`401 TOKEN_REUSE` revokes entire family); explicit revocation on logout, password change, and password reset |
| CSRF | Double-submit `HttpOnly` `voxora.csrf` cookie verified with `crypto.timingSafeEqual` against `X-CSRF-Token` / `_csrf` |
| Role Isolation | Unified `users` collection; public registration hardcodes `role: 'user'`; admin bootstrap via CLI only (`npm run create-admin`); `requireRole('admin')` for admin routes |
| Rate Limiting | Upstash Redis distributed atomic Lua limiters: login (`10/15m`), OTP email (`5/15m`), OTP verify (`10/15m`), upload (`20/1h`), AI search (`30/15m`), session create (`10/1h`), token (`30/1h`) |
| Data Ownership | Every document, chunk, voice session, and transcript query filters by `userId`; Atlas `$vectorSearch` pre-filters `userId`, `documentId`, and `activeVersion` |
| LiveKit & Agent | LiveKit room tokens are short-lived, single-room, microphone-only, never stored; agent metadata contains only `sessionId` |
| Uploads | Extension, magic-byte signature, PDF structure, DOCX ZIP-bomb bounds, random storage keys, worker-thread extraction timeouts |
| Headers & XSS | Helmet CSP, `Permissions-Policy: microphone=(self)`, escaped EJS, `textContent` for transcripts, Pino log redaction for tokens/passwords/cookies |

## Secret Rotation
- Rotate `JWT_ACCESS_SECRET` to invalidate active short-lived access tokens; call `revokeAllUserRefreshTokens` or revoke `refreshtokens` to force re-login.
- Rotate `INTERNAL_API_TOKEN` on both the web server and LiveKit agent worker together.
- Rotate `UPSTASH_REDIS_REST_TOKEN`, `CLOUDINARY_API_SECRET`, `GEMINI_API_KEY`, `SARVAM_API_KEY`, and `SMTP_PASS` in their respective provider dashboards and deployment env vars.
