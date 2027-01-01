# Security Architecture

## Implemented Controls

- **Password Hashing:** **Argon2id** (`argon2`) with per-user salts; plaintext passwords are never stored or logged.
- **JWT & Refresh Token Rotation:** Short-lived HS256 `HttpOnly`, `SameSite=Lax`, `Secure` (prod) access cookies (`voxora.at`), paired with opaque refresh tokens stored only as **SHA-256 hashes** in `refreshtokens`. Refresh rotation detects token reuse and revokes the entire `familyId`.
- **CSRF Protection:** Double-submit CSRF (`voxora.csrf` cookie + `X-CSRF-Token` header) enforced on all state-changing browser routes.
- **Rate Limiting & Account Lockout:** Upstash Redis atomic rate limiters (with in-memory fallback) on OTP requests, OTP verification (max 5 attempts), login (account locked for 15 minutes after 5 failures), uploads, AI search, and session creation.
- **Input & Upload Validation:** Zod schema validation on API inputs; magic-byte signature verification, PDF page/char caps, and DOCX ZIP-bomb/nested-path/macro (`word/vbaProject.bin`, executables) checks via `yauzl` in [src/utils/fileSignature.js](file:///d:/Codes/Projects/VOXORA/src/utils/fileSignature.js).
- **Private Signed Cloudinary Uploads:** `CLOUDINARY_API_SECRET` stays strictly server-side; uploads use `type: 'private'`, HMAC-SHA256 `uploadToken` (15m TTL), server-side `client.api.resource` verification, and SHA-256 deduplication.
- **Internal Service Authentication:** `/internal/v1/*` routes require `Authorization: Bearer <INTERNAL_API_TOKEN>` (min 32 chars, timing-safe comparison).
- **Security Headers & CSP ([src/app.js](file:///d:/Codes/Projects/VOXORA/src/app.js)):** Helmet CSP disallows `unsafe-inline`, sets `object-src 'none'` and `frame-ancestors 'none'`, restricts `connect-src` to `'self'`, `LIVEKIT_URL` origin, and `https://api.cloudinary.com` (only when `STORAGE_PROVIDER=cloudinary`), and sets `Permissions-Policy: microphone=(self)`.
- **Log Redaction ([src/utils/logger.js](file:///d:/Codes/Projects/VOXORA/src/utils/logger.js)):** Pino redacts `authorization`, `cookie`, `password`, `token`, `accessToken`, `refreshToken`, `JWT_ACCESS_SECRET`, and `UPSTASH_REDIS_REST_TOKEN`.

## Known Security Considerations
- **Atlas Network Allowlist:** Vercel Hobby lacks static outbound IPs, so Atlas Network Access requires `0.0.0.0/0` — mitigate with a least-privilege DB user (`readWrite` on `voxora` only) and strong SCRAM-SHA credentials.
- **Gemini Free Tier Data Policy:** Google AI Studio's free tier may use inputs/outputs for product improvement; avoid uploading regulated PII documents unless using a paid Gemini billing tier.
