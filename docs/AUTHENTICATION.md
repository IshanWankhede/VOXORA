# Authentication

- **Admins:** server-side sessions (`express-session` + `connect-mongo`). No JWT: one server-rendered app needs revocable sessions.
- **Provisioning:** `npm run admin:create` prompts for email, name and password. No public registration.
- **Hashing:** argon2id via the `argon2` package; minimum 12 characters for new passwords.
- **Cookie:** `dc.sid`, HttpOnly, SameSite=Lax, Secure in production, idle 30 min (rolling), absolute 8 h.
- **Login:** regenerate session ID; 5 failures locks 15 minutes; limiter 10 per 15 min per IP; dummy hash verify for unknown emails.
- **CSRF:** synchronizer token (`csrf-sync`) in hidden `_csrf` field or `X-CSRF-Token`. Excluded: `/internal`, `/webhooks` (not cookie-authenticated). Multipart upload sends the token in the header, checked before Multer.
- **Authorization:** every admin query includes `userId`.
- **Agent:** random 32+ byte bearer token, compared with `crypto.timingSafeEqual`; internal routes bound to a private network in production where possible.
- **Failures:** pages redirect to `/login`; APIs return 401 JSON.
- **LiveKit tokens:** minted only by the web service after the login session and record ownership are checked. Identity `u_<userId>_<sessionId>`, one room, TTL TOKEN_TTL_SECONDS, microphone publish only, no data publish, no admin grants. A token is a bearer credential: HTTPS only, never logged or stored.
- **Three separate credentials:** login cookie (browser to web), LiveKit token (browser to room), internal token (agent to web).
- **Tests:** fixation, lockout, CSRF missing/wrong, expired session, cross-owner 404, token grants decoded and asserted.
