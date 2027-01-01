# HTTP API

| Class | Prefix | Auth |
|---|---|---|
| Public | `/healthz`, `/readyz`, `/api/v1/auth/csrf`, `/api/v1/auth/login` | none |
| Admin | `/api/v1/*` | session cookie; `X-CSRF-Token` on unsafe methods |
| Internal | `/internal/v1/*` | `Authorization: Bearer INTERNAL_API_TOKEN` |
| Webhook | `/webhooks/livekit` | LiveKit signature |

Success `{"data":…,"meta":{"requestId":"r1"}}`; error `{"error":{"code":"…","message":"…","details":[]},"meta":{…}}`.
Lists: `page` (1), `limit` (20, max 100), allow-listed `sort`. Common: 400 VALIDATION_ERROR, 401, 403, 404 (also other users' records), 429, 500, 503.

## Authentication
| Endpoint | Body | Success | Errors |
|---|---|---|---|
| GET /api/v1/auth/csrf | | 200 `{csrfToken}` | |
| POST /api/v1/auth/otp/request | `{email}` | 200 `{maskedEmail,expiresInSeconds,cooldownSeconds,message}` | 400, 403, 429 OTP_COOLDOWN, 502, 503 EMAIL_UNAVAILABLE |
| POST /api/v1/auth/otp/verify | `{email,otp}` | 200 `{verified:true,email}` | 400 INVALID_OTP/OTP_EXPIRED, 403, 429 OTP_MAX_ATTEMPTS |
| POST /api/v1/auth/otp/change-email | `{email?}` | 200 `{cleared:true}` | 403 |
| POST /api/v1/auth/register | `{name,email,password,confirmPassword,acceptTerms}` | 201 `{user,admin,csrfToken,redirectTo}` | 400, 403 EMAIL_NOT_VERIFIED, 409 DUPLICATE_ACCOUNT |
| POST /api/v1/auth/verify-email/resend | | 200 `{sent,alreadyVerified,maskedEmail,cooldownSeconds}` | 401, 403, 429 OTP_COOLDOWN, 503 EMAIL_UNAVAILABLE |
| POST /api/v1/auth/verify-email/confirm | `{otp}` | 200 `{verified:true,user}` | 400 INVALID_OTP, 401, 403, 429 |
| POST /api/v1/auth/forgot-password | `{email}` | 200 `{message}` (generic) | 400, 403, 429, 503 EMAIL_UNAVAILABLE |
| POST /api/v1/auth/reset-password | `{token,newPassword,confirmPassword}` | 200 `{message}` | 400 INVALID_TOKEN, 403, 429 |
| POST /api/v1/auth/login | `{email,password,rememberMe?,next?}` | 200 `{admin,user,csrfToken,redirectTo}` | 401 INVALID_CREDENTIALS, 423 |
| POST /api/v1/auth/logout | | 204 | 403 |
| GET /api/v1/auth/me | | 200 `{id,email,name,role,createdAt}` | 401 |
| PATCH /api/v1/auth/profile | `{name}` | 200 `{id,email,name,role,createdAt}` | 400, 401, 403 |
| POST /settings/profile (form) | `name` | 302 `/settings?status=profile_updated` | 400, 403 |
| POST /settings/password (form) | `current, new, confirm?` | 302 `/settings?status=password_updated` | 400, 401, 403 |

Example: `POST /api/v1/auth/login {"email":"a@example.com","password":"long passphrase"}` → `{"data":{"admin":{"id":"a1","name":"Admin"},"csrfToken":"x"}}`

## Documents
Shape: `{"id":"d1","name":"admissions.pdf","status":"ready","chunkCount":42,"warnings":[],"error":null}`

| Endpoint | Input | Success | Errors |
|---|---|---|---|
| POST /api/v1/documents | multipart `file` | 202 | 409 DUPLICATE_DOCUMENT, 413, 415 |
| GET /api/v1/documents | page, limit, status, q, sort | 200 list | |
| GET /api/v1/documents/:id | | 200 + preview | 404 |
| GET /api/v1/documents/:id/status | | 200 `{status,stage,error}` | 404 |
| POST /api/v1/documents/:id/reprocess | | 202 | 409 ALREADY_PROCESSING, DOCUMENT_IN_USE |
| DELETE /api/v1/documents/:id | | 204 | 409 DOCUMENT_IN_USE |

Example: `curl -b c.txt -H "X-CSRF-Token: $T" -F file=@a.pdf $BASE/api/v1/documents` → `202 {"data":{"id":"d1","status":"queued"}}`

## Knowledge
`POST /api/v1/knowledge/search` `{"query":"last date","documentIds":["d1"],"topK":5}` → `{"data":{"found":true,"results":[{"documentName":"a.pdf","page":2,"chunkIndex":3,"score":0.8,"text":"…"}]}}`; 409 DOCUMENT_NOT_READY.
`GET /api/v1/knowledge/documents/:id/chunks?page=1` → `[{index,page,text}]`.

## Voice sessions
### POST /api/v1/sessions
Body: `{"documentIds":["d1","d2"],"language":"auto"}`.
`201`:
```json
{"data":{"sessionId":"7b0c","status":"pending","livekitUrl":"wss://…","token":"<jwt>","expiresInSeconds":600}}
```
The token is returned once and not stored. `Cache-Control: no-store`.
Errors: 409 SESSION_ALREADY_OPEN (details.sessionId), 422 DOCUMENT_NOT_READY, 503 VOICE_UNAVAILABLE.

| Endpoint | Purpose | Success | Errors |
|---|---|---|---|
| POST /api/v1/sessions/:sessionId/token | rejoin after reload | 200 `{livekitUrl,token}` | 404, 409 SESSION_CLOSED |
| POST /api/v1/sessions/:sessionId/end | end; idempotent | 200 session | 404 |
| GET /api/v1/sessions | history: page, status, from, to, sort | 200 list | |
| GET /api/v1/sessions/:sessionId | details and events | 200 | 404 |
| GET /api/v1/sessions/:sessionId/messages | transcript, page | 200 `[{seq,role,text,language,interrupted,sources}]` | 404 |
| DELETE /api/v1/sessions/:sessionId | delete history | 204 | 409 SESSION_OPEN |

Example: `POST /api/v1/sessions/7b0c/end` → `{"data":{"sessionId":"7b0c","status":"completed","duration":184,"endReason":"user"}}`

## Internal agent API
| Endpoint | Body | Response |
|---|---|---|
| GET /internal/v1/ping | | `200 {"data":{"status":"ok"}}` |
| GET /internal/v1/sessions/:sessionId | | `{roomName,participantIdentity,language,documentNames,status,limits}` |
| POST …/agent-joined | `{jobId,roomName}` | 204; 409 ROOM_MISMATCH, ALREADY_CLAIMED, SESSION_CLOSED |
| POST …/activate | `{participantIdentity}` | 204; pending→active |
| POST …/search | `{query,topK?}` | `{found,results}`; 409 SESSION_CLOSED |
| POST …/messages | `{messages:[{messageId,seq,role,text,language,interrupted,grounded,sources}]}` | 204, idempotent; accepted up to 60 s after close |
| POST …/events | `{eventId,type,occurredAt,data}` | 204 |

Event types: `language_changed{language}`, `first_audio{ms}`, `error{code}`, `ended{reason}`. All bodies are validated; no document ID is accepted.

## Webhook
`POST /webhooks/livekit`: raw body parsed before JSON middleware, verified with `WebhookReceiver` (`livekit-server-sdk`), deduplicated by event id. `room_finished` closes an open session; `participant_left` of the user starts a 30 s grace period handled by the agent. Invalid signature → 401. Webhooks need a public URL; locally the cleanup job covers their absence.
