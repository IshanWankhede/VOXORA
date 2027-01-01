# Authentication & Session Security

VOXORA uses **stateless JWT access cookies** paired with **rotating, SHA-256 hashed refresh tokens** stored in MongoDB Atlas (`refreshtokens`), plus email OTP verification for registration and password resets.

## Components

- **Routes:** [src/routes/api/auth.js](file:///d:/Codes/Projects/VOXORA/src/routes/api/auth.js)
- **Controller:** [src/controllers/authController.js](file:///d:/Codes/Projects/VOXORA/src/controllers/authController.js)
- **Services:** [src/services/authService.js](file:///d:/Codes/Projects/VOXORA/src/services/authService.js), [src/services/jwtService.js](file:///d:/Codes/Projects/VOXORA/src/services/jwtService.js), [src/services/otpService.js](file:///d:/Codes/Projects/VOXORA/src/services/otpService.js)
- **Middleware:** [src/middleware/requireAuth.js](file:///d:/Codes/Projects/VOXORA/src/middleware/requireAuth.js), [src/middleware/csrf.js](file:///d:/Codes/Projects/VOXORA/src/middleware/csrf.js)

## Cookie & Token Design

| Cookie | Purpose | Flags | Default TTL |
|---|---|---|---|
| `voxora.at` | Signed HS256 JWT access token (`sub`, `role`, `name`, `email`, `isEmailVerified`) | `HttpOnly`, `SameSite=Lax`, `Secure` (prod) | `900s` (15 min) |
| `voxora.rt` | Opaque random refresh token (stored only as SHA-256 hash in `refreshtokens`) | `HttpOnly`, `SameSite=Lax`, `Secure` (prod) | `604800s` (7 days) |
| `voxora.csrf` | Double-submit CSRF cookie matched against `X-CSRF-Token` header | `SameSite=Lax`, `Secure` (prod) | Session / rotated |
| `voxora.otp` | Short-lived signed cookie binding OTP verification state to browser | `HttpOnly`, `SameSite=Lax`, `Secure` (prod) | Short-lived |

## Flows

1. **Registration OTP:**
   - `POST /api/v1/auth/otp/request` generates a 6-digit OTP, stores its SHA-256 hash in `EmailOtp` (`purpose: 'registration'`), and sends it via [emailService.js](file:///d:/Codes/Projects/VOXORA/src/services/emailService.js) (Brevo/SMTP).
   - `POST /api/v1/auth/otp/verify` validates the 6-digit code (max 5 attempts) and marks `verified: true`.
   - `POST /api/v1/auth/register` hashes the password with **Argon2id**, creates a `User` in `users` with `role: 'user'` (never trusting client-supplied roles), and issues auth cookies.
2. **Login & Lockout:**
   - `POST /api/v1/auth/login` verifies `passwordHash` via Argon2id. Five consecutive failures lock the account (`lockedUntil`) for 15 minutes (`423 Locked`).
   - Successful login creates a `RefreshToken` record with a new `familyId` and sets `voxora.at`, `voxora.rt`, and `voxora.csrf`.
3. **Transparent Token Refresh & Reuse Detection:**
   - [public/js/core/auth-client.js](file:///d:/Codes/Projects/VOXORA/public/js/core/auth-client.js) intercepts `401` responses on `/api/v1/*` and calls `POST /api/v1/auth/refresh` (deduplicated via `inFlightRefresh`).
   - `requireAuthPage` also performs transparent SSR refresh on expired `voxora.at` before redirecting to `/login`.
   - `rotateRefreshToken` atomically revokes the presented token and issues a replacement in the same `familyId`. If an already-revoked token is replayed, the **entire token family is revoked** (`revokedAt` set on all tokens in `familyId`).
4. **Password Reset & Logout:**
   - Password reset uses `EmailOtp` (`purpose: 'password_reset'`), updates `passwordHash`, and revokes all active `RefreshToken` documents for that user.
   - `POST /api/v1/auth/logout` revokes the current refresh token and clears auth cookies.
