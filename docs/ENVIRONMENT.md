# Environment Variables
Template: [.env.example](../.env.example). Validated at startup; values are never printed.

| Variable | Process | Required when |
|---|---|---|
| NODE_ENV, PORT, APP_BASE_URL | web | always (defaults for first two) |
| MONGODB_URI, SESSION_SECRET | web | always (from phases 03, 04) |
| JWT_ACCESS_SECRET, JWT_ACCESS_TTL_SECONDS, JWT_REFRESH_TTL_SECONDS | web | `JWT_ACCESS_SECRET` required in production; TTLs default to `900`s and `604800`s |
| ADMIN_NAME, ADMIN_EMAIL, ADMIN_PASSWORD | cli (`npm run create-admin`) | only when bootstrapping the initial admin account |
| UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN | web | optional; enables Upstash Redis distributed rate limiting and caching |
| LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET | both | voice (phase 12+) |
| AGENT_NAME | both | default `VOXORA-agent` (in `src/config/env.js` and `.env.example`) |
| INTERNAL_API_TOKEN | both | phase 12+ |
| WEB_INTERNAL_URL | agent | phase 12+ |
| EMBEDDING_PROVIDER (web), LLM_PROVIDER (both), STT_PROVIDER, TTS_PROVIDER (agent) | | default mock; production refuses mock |
| GEMINI_API_KEY | both | gemini selected |
| GEMINI_EMBEDDING_MODEL | web | default gemini-embedding-2 |
| GEMINI_LLM_MODEL | both | gemini LLM; choose a current Flash/Flash-Lite ID from official docs |
| SARVAM_API_KEY | agent | sarvam selected |
| STORAGE_PROVIDER | both | default `local`; set `cloudinary` for persistent cloud document storage |
| CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET | both | required when `STORAGE_PROVIDER=cloudinary` |
| CLOUDINARY_FOLDER | web | optional (default `voxora/documents`) |
| STORAGE_DIR, MAX_UPLOAD_BYTES, MAX_PDF_BYTES, MAX_DOCX_BYTES, MAX_TXT_BYTES, MAX_PDF_PAGES, MAX_EXTRACTED_CHARS, EMBEDDING_DIMS, VECTOR_STORE, RETRIEVAL_MIN_SCORE | web | optional |
| DEFAULT_LANGUAGE | both | optional |
| TOKEN_TTL_SECONDS, MAX_SESSION_SECONDS, IDLE_TIMEOUT_SECONDS, TRANSCRIPT_RETENTION_DAYS | web (agent reads limits from context) | optional |
| EMAIL_PROVIDER | web | default `disabled`; set `brevo` or `smtp` to enable transactional emails |
| SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS | web | required when `EMAIL_PROVIDER` is enabled (Brevo defaults: `smtp-relay.brevo.com`, `587`, `false`) |
| EMAIL_FROM_NAME, EMAIL_FROM_ADDRESS | web | `EMAIL_FROM_ADDRESS` required when `EMAIL_PROVIDER` is enabled |

**Removed:** TELEPHONY_MODE, ALLOW_REAL_CALLS, LIVEKIT_SIP_TRUNK_ID, SIP_ALLOWED_NUMBERS, CALL_WINDOW, MAX_CONCURRENT_CALLS, RINGING_TIMEOUT_SECONDS, MAX_CALL_SECONDS, PHONE_ENC_KEY, PHONE_HMAC_KEY, ORG_NAME.
