# Authentication & Account Management

## Architecture
- **Session-Based Authentication:** Server-side sessions via `express-session` + `connect-mongo` (`sessions` collection). No JWT is used for web authentication.
- **Roles:** Two roles on the `Admin` model (`admins` collection):
  - `user` — Standard account created via public OTP-verified registration (`GET /register`, `POST /api/v1/auth/register`).
  - `admin` — Provisioned only via `npm run admin:create` (never assignable via public registration or profile updates).
- **Password Hashing:** `argon2id` via `argon2`; minimum 12 characters.
- **Cookie:** `dc.sid`, `HttpOnly`, `SameSite=Lax`, `Secure` in production, idle 30 min (rolling) / absolute 8 h (or 7 days when `rememberMe: true` is selected on login).

## Registration & 6-Digit Email OTP Flow
```mermaid
sequenceDiagram
  participant U as User Browser
  participant W as Express Web
  participant DB as MongoDB (EmailOtp)
  participant S as Brevo SMTP
  U->>W: POST /api/v1/auth/otp/request {email}
  W->>DB: Upsert SHA-256(email:otp), 5m TTL, 60s cooldown
  W->>S: Send 6-digit OTP ("Your VOXORA verification code")
  U->>W: POST /api/v1/auth/otp/verify {email, otp}
  W->>DB: timingSafeEqual check, max 5 attempts, atomic mark verified
  U->>W: POST /api/v1/auth/register {name, email, password, confirmPassword, acceptTerms}
  W->>DB: Consume verified EmailOtp, create User (isEmailVerified: true)
  W-->>U: 201 + regenerated session cookie
```

- **OTP Security Controls (`src/services/otpService.js` & `src/models/EmailOtp.js`):**
  - 6 numeric digits generated via `crypto.randomInt(100000, 1000000)`.
  - Stored in MongoDB (`emailotps`) strictly as a SHA-256 hash (`otpHash`, `select: false`) with automatic TTL cleanup (`recordExpiresAt`).
  - 5-minute OTP expiry, 60-second resend cooldown (`429 OTP_COOLDOWN`), maximum 5 verification attempts per OTP (`429 OTP_MAX_ATTEMPTS`), and atomic single-use consumption.
  - Issuing a new OTP invalidates any previous OTP for that email; changing email (`POST /api/v1/auth/otp/change-email`) clears pending OTP state.
  - Anti-enumeration: `POST /api/v1/auth/otp/request` returns a generic `200` message even if the email already belongs to an account (without sending an email).
- **Login (`POST /api/v1/auth/login`):** Dummy hash verification for unknown/inactive accounts, 5 failed attempts lock for 15 minutes (`423 ACCOUNT_LOCKED`), rate-limited (10/15 min per IP), rejects unverified accounts (`403 EMAIL_NOT_VERIFIED`), regenerates session ID, and validates safe relative `next` return URL (`sanitizeReturnUrl`).
- **Logout (`POST /api/v1/auth/logout`):** Destroys server-side session and clears `dc.sid`.
- **Profile & Password (`PATCH /api/v1/auth/profile`, `POST /settings/profile`, `POST /settings/password`):** Users can update `name` and change their password (verifying current password, revoking all other active sessions, and sending a security notification email if SMTP is configured).
- **Forgot & Reset Password (`POST /api/v1/auth/forgot-password`, `POST /api/v1/auth/reset-password`):** Generic `200` response, single-use SHA-256 hashed reset token (`30` min TTL), invalidates all sessions on reset, and sends a password-changed alert.
- **CSRF & Isolation:** Synchronizer token (`csrf-sync`) in `_csrf` or `X-CSRF-Token`. Every document, chunk, voice session, conversation message, and vector search query is strictly scoped by `userId`.
