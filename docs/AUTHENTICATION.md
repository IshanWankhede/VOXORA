# Authentication & Account Management

## Architecture
- **Session-Based Authentication:** Server-side sessions via `express-session` + `connect-mongo` (`sessions` collection). No JWT is used for web authentication.
- **Roles:** Two roles on the `Admin` model (`admins` collection):
  - `user` — Standard account created via public registration (`GET /register`, `POST /api/v1/auth/register`).
  - `admin` — Provisioned only via `npm run admin:create` (never assignable via public registration or profile updates).
- **Password Hashing:** `argon2id` via `argon2`; minimum 12 characters.
- **Cookie:** `dc.sid`, `HttpOnly`, `SameSite=Lax`, `Secure` in production, idle 30 min (rolling) / absolute 8 h (or 7 days when `rememberMe: true` is selected on login).

## Flows
- **Registration (`POST /api/v1/auth/register`):** Validates `name`, normalized `email`, `password` (`>= 12`), `confirmPassword`, and `acceptTerms === true`. Enforces unique email index (`409 DUPLICATE_ACCOUNT`), hashes password with `argon2id`, assigns `role: 'user'` server-side, regenerates session ID, and redirects to `/?welcome=1`.
- **Login (`POST /api/v1/auth/login`):** Dummy hash verification for unknown/inactive accounts (prevents enumeration), 5 failed attempts lock for 15 minutes (`423 ACCOUNT_LOCKED`), rate-limited (10/15 min per IP), regenerates session ID, validates safe relative `next` return URL (`sanitizeReturnUrl`).
- **Logout (`POST /api/v1/auth/logout`):** Destroys server-side session and clears `dc.sid`.
- **Profile & Password (`PATCH /api/v1/auth/profile`, `POST /settings/profile`, `POST /settings/password`):** Users can update `name` and change their password (verifying current password and revoking all other active sessions). Email changes and automated password reset emails are not active because no email provider is configured (`/forgot-password` informs users accordingly).
- **CSRF:** Synchronizer token (`csrf-sync`) in `_csrf` or `X-CSRF-Token`. Excluded: `/internal/v1/*`, `/webhooks/*`.
- **Multi-User Isolation:** Every document, chunk, voice session, conversation message, and vector search query is strictly scoped by `userId` derived from the authenticated session (`req.adminId`).
- **LiveKit Tokens:** Minted only by Express after checking session auth and document/session ownership. Identity `u_<userId>_<sessionId>`, one room, TTL `TOKEN_TTL_SECONDS`, microphone publish only.
