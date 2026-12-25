# Security

| Area | Control |
|---|---|
| LiveKit secrets | server env only; never in views, JS or logs |
| Access tokens | short TTL, one room, microphone only, not stored, `no-store` |
| Identity | server-generated; agent checks it |
| Room authorization | token only for the owner of an open session |
| Ownership | every document and session query includes `userId` |
| Agent context | metadata holds only sessionId; scope loaded server-side |
| Auth | argon2id, server sessions, CSRF, lockout |
| Rate limits | login 10/15 min, upload 20/h, session create 10/h, token 30/h |
| Cost/abuse | one open session, max duration, idle timeout |
| Uploads | size, signature, zip-bomb limit, random name, parser timeout |
| Input | zod schemas, sanitizeFilter |
| XSS | escaped EJS, `textContent` for transcripts, CSP |
| Headers | `Permissions-Policy: microphone=(self)` |
| Microphone | requested only on user action; indicator; tracks stopped at end |
| Prompt injection | documents and speech are data; two tools only |
| Transcripts | owner only, TTL, deletable; notice before start |
| Logs | redact cookies, authorization, tokens, message text |
| Third parties | audio/text goes to LiveKit, Sarvam, Gemini; use non-sensitive documents on free tiers and check terms |

Audio is not recorded by the application.

## Secret rotation
Session secret supports old and new. Rotate internal token on both services together, provider keys on exposure.

## Threat model
| Threat | Mitigation | Residual |
|---|---|---|
| Token theft | TTL, single room, HTTPS | usable until expiry |
| Joining another room | grant bound to room | secret leak |
| Forged session metadata | server validates session, room, identity | secret leak |
| Cross-user documents | ownership checks, server-side scope | code bugs: test |
| Leaked internal token | private route, proxy block | read/write of sessions until rotated |
| Quota exhaustion | limits above | compromised account |
| Injected document | framing, minimal tools | wording influence |
| Malicious file | validation, limits | parser bugs |
