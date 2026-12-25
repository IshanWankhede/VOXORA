# PHASE 04: Authentication and Admin Management

## Objective
Secure the app with session login, CSRF, lockout and audit logging.

## Prerequisites
Acceptance criteria of PHASE_02, PHASE_03 met and approved.

Reference docs: AUTHENTICATION, API, DATABASE, SECURITY.

## Scope
- Admin and AuditLog models
- argon2id
- express-session with connect-mongo
- csrf-sync
- login/logout/me/csrf
- admin:create CLI
- page and API guards
- password change in Settings

**Not in this phase:** registration; roles; OAuth.

## Implementation tasks
- Follow AUTHENTICATION.md exactly: regenerate session on login, idle and absolute expiry
- Password change is a page form POST /settings/password requiring the current password, then destroying other sessions
- Add it to API.md

## Files to create
- src/models/{Admin,AuditLog}.js
- src/services/{authService,auditService}.js
- src/controllers/authController.js
- src/routes/api/auth.js
- src/middleware/{session,csrf,requireAuth,rateLimit,validate}.js
- scripts/admin-create.js
- tests/api/auth.test.js

## Files to modify
- src/app.js
- src/routes/pages.js
- src/views/pages/{login,settings}.ejs
- src/config/env.js

## Backend changes
API: /api/v1/auth/{login,logout,me,csrf}; POST /settings/password

## Frontend changes
Login, settings, user menu

## Database changes
admins, auditlogs, sessions

## LiveKit changes
None in this phase.

## Security considerations
- Same error for unknown email and wrong password
- CSRF on every unsafe cookie route

## Testing requirements
- success, failure, lockout, fixation, CSRF, expiry, rate limit

## Acceptance criteria
- No dashboard page is reachable signed out
- all auth tests pass

## Definition of Done
- Acceptance criteria demonstrated with command output.
- New and earlier tests and lint pass.
- `.env.example` and docs updated; no secrets committed.
- No later-phase work.

## Expected outputs
Protected dashboard.

## Common mistakes
- Default admin credentials
- MemoryStore sessions
- returning passwordHash
