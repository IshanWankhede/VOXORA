# Authentication & Authorization

VOXORA uses stateless `HttpOnly` JWT access cookies paired with rotating, SHA-256 hashed refresh tokens stored in MongoDB Atlas (`refreshtokens`). Tokens are never stored in `localStorage`.

---

## 1. Users & Roles

All accounts (both standard users and administrators) live in the unified `users` collection ([src/models/User.js](../src/models/User.js)):
- `role`: `'user'` (default) or `'admin'`.
- `registerUser()` in [src/services/authService.js](../src/services/authService.js) always hardcodes `role: 'user'` and validates input via Zod in [src/routes/api/auth.js](../src/routes/api/auth.js). Any client-supplied `role` field is ignored.
- Initial administrator accounts are created explicitly via CLI (`npm run create-admin` -> [scripts/create-admin.js](../scripts/create-admin.js)), which calls `authService.bootstrapAdmin()` and skips creation if any `role: 'admin'` account already exists.
- Passwords require at least `12` characters and are hashed with **Argon2id** (`argon2.argon2id`).
- Failed logins increment `failedLogins`; `5` consecutive failures lock the account for `15` minutes (`423 ACCOUNT_LOCKED`).

---

## 2. Cookies & Token Design

| Cookie | Purpose | Flags | TTL |
|---|---|---|---|
| `voxora.at` | Short-lived HS256 JWT access token (`sub`, `role`, `name`, `email`, `isEmailVerified`, `type: 'access'`) | `HttpOnly`, `SameSite=Lax`, `Secure` in prod, `Path=/` | `JWT_ACCESS_TTL_SECONDS` (default `900s` / 15 min) |
| `voxora.rt` | Opaque 48-byte random refresh token (stored as SHA-256 hash in `refreshtokens`) | `HttpOnly`, `SameSite=Lax`, `Secure` in prod, `Path=/` | `JWT_REFRESH_TTL_SECONDS` (default `604800s` / 7 days; `30d` with `rememberMe`) |
| `voxora.csrf` | Double-submit CSRF token | `HttpOnly`, `SameSite=Lax`, `Secure` in prod, `Path=/` | Session/browser lifetime |
| `voxora.otp` | Signed short-lived JWT tracking multi-step OTP email state | `HttpOnly`, `SameSite=Lax`, `Secure` in prod, `Path=/` | `30` minutes |

---

## 3. Flows

### Registration & Email OTP Verification
1. When `EMAIL_PROVIDER` is enabled (e.g., `brevo` or `smtp`):
   - `POST /api/v1/auth/otp/request` validates the email, checks uniqueness, issues a 6-digit OTP stored hashed in `emailotps` (`purpose: 'registration'`), sends the email, and sets `voxora.otp`.
   - `POST /api/v1/auth/otp/verify` verifies the 6-digit code and marks the email verified in `EmailOtp` and `voxora.otp`.
   - `POST /api/v1/auth/register` consumes the verified OTP state, creates the `User` (`role: 'user'`), issues `voxora.at` + `voxora.rt` + rotated `voxora.csrf`, and clears `voxora.otp`.
2. When `EMAIL_PROVIDER=disabled` (local dev/tests without SMTP): `POST /api/v1/auth/register` creates the account directly with `isEmailVerified: true` and issues auth cookies.

### Login
- `POST /api/v1/auth/login` verifies email + Argon2id password (using a constant-time dummy hash on unknown emails), checks `active` and `lockedUntil`, issues `voxora.at` + `voxora.rt`, rotates `voxora.csrf`, and records an `AuditLog` entry.

### Refresh-Token Rotation & Reuse Detection
Implemented in `rotateRefreshToken()` ([src/services/jwtService.js](../src/services/jwtService.js)):
1. `POST /api/v1/auth/refresh` hashes the `voxora.rt` cookie with SHA-256 and atomically claims the active record (`revokedAt: null`, `expiresAt > now`).
2. A new refresh token is issued in the same `familyId`, linked via `replacedByTokenId`, and returned with a fresh `voxora.at` and rotated `voxora.csrf`.
3. **Concurrent Refresh:** Simultaneous requests with the same token share the in-flight rotation promise (`inFlightRotations`) or receive `409 CONCURRENT_REFRESH` within the `2000ms` grace window.
4. **Reuse Detection:** Presenting an already-revoked token outside the grace window revokes **all** active tokens in that `familyId`, clears auth cookies, logs `auth.refresh.reuse_detected`, and returns `401 TOKEN_REUSE`.

### Logout & Password Reset Revocation
- `POST /api/v1/auth/logout` revokes the current `voxora.rt` record in MongoDB (`revokedAt: now`) and clears `voxora.at` and `voxora.rt`.
- **Forgot-Password OTP:**
  - `POST /api/v1/auth/password-reset/otp/request` sends a 6-digit reset OTP (`purpose: 'password_reset'`) with anti-enumeration response.
  - `POST /api/v1/auth/password-reset/otp/verify` issues a one-time `resetGrant` stored in `voxora.otp`.
  - `POST /api/v1/auth/password-reset/complete` consumes the grant, updates `passwordHash`, resets `failedLogins`, and calls `revokeAllUserRefreshTokens(userId)` to invalidate all active sessions.
- **Password Change (`POST /settings/password`):** Verifies the current password, updates `passwordHash`, revokes all existing refresh tokens for the user, and issues a fresh token pair for the current browser.

---

## 4. Middleware & CSRF Protection

- `requireAuthApi` ([src/middleware/requireAuth.js](../src/middleware/requireAuth.js)): Verifies `voxora.at`. Returns `401 ACCESS_TOKEN_EXPIRED` if expired or `401 UNAUTHENTICATED` if missing/invalid. Sets `req.adminId`, `req.userRole`, and `req.authUser`.
- `requireAuthPage`: Verifies `voxora.at`; if missing/expired while `voxora.rt` is present, transparently rotates `voxora.rt` server-side so page refreshes stay signed in. Otherwise redirects to `/login?next=...`.
- `requireRole(role)`: Enforces `req.userRole === role`, returning `403 FORBIDDEN` otherwise.
- `csrfProtection` ([src/middleware/csrf.js](../src/middleware/csrf.js)): Validates `X-CSRF-Token` header or `body._csrf` against the `HttpOnly` `voxora.csrf` cookie using `crypto.timingSafeEqual` on all state-changing requests (`POST`, `PATCH`, `DELETE`, etc.).
