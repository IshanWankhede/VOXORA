# Environment Variables

All environment variables are validated at startup via Zod in [src/config/env.js](file:///d:/Codes/Projects/VOXORA/src/config/env.js) without leaking values in error messages. Copy [.env.example](file:///d:/Codes/Projects/VOXORA/.env.example) to `.env` for local development.

## Application & Security (Web)

| Variable | Required | Process | Default / Placeholder | Notes |
|---|---|---|---|---|
| `NODE_ENV` | Yes | All | `development` | `production` enforces Atlas, Cloudinary, `trust proxy`, secure cookies |
| `PORT` | Optional | Web | `3000` | Vercel sets automatically |
| `APP_BASE_URL` | Yes | Web | `http://localhost:3000` | Public HTTPS origin in production |
| `LOG_LEVEL` | Optional | All | `info` (`silent` in test) | `fatal`..`trace`\|`silent` |
| `JWT_ACCESS_SECRET` | Prod Required | Web | `""` | Min 16 chars; required in production |
| `JWT_ACCESS_TTL_SECONDS` | Optional | Web | `900` | 15 minutes |
| `JWT_REFRESH_TTL_SECONDS` | Optional | Web | `604800` | 7 days |
| `ADMIN_NAME` / `ADMIN_EMAIL` / `ADMIN_PASSWORD` | Bootstrap Only | CLI | `""` | Used only by `npm run create-admin` |

## Database & Redis

| Variable | Required | Process | Default / Placeholder | Notes |
|---|---|---|---|---|
| `MONGODB_URI` | Prod Required | Web, Worker | `mongodb+srv://USERNAME:PASSWORD@cluster/voxora?...` | Primary Atlas URI |
| `UPSTASH_REDIS_REST_URL` | Optional | Web, Worker | `""` | Must pair with token |
| `UPSTASH_REDIS_REST_TOKEN` | Optional | Web, Worker | `""` | Server-only secret |

## Storage & Upload Limits

| Variable | Required | Process | Default / Placeholder | Notes |
|---|---|---|---|---|
| `STORAGE_PROVIDER` | Prod=`cloudinary` | All | `local` | Production fails fast unless `cloudinary` |
| `STORAGE_DIR` | Dev Only | Web, Worker | `./storage` | Local disk storage path |
| `CLOUDINARY_CLOUD_NAME` / `CLOUDINARY_API_KEY` / `CLOUDINARY_API_SECRET` | When `cloudinary` | Web, Worker | `""` | Private `raw` asset storage |
| `CLOUDINARY_FOLDER` | Optional | Web, Worker | `voxora/documents` | Folder prefix |
| `MAX_UPLOAD_BYTES` / `MAX_PDF_BYTES` / `MAX_DOCX_BYTES` | Optional | Web, Worker | `10485760` (10 MB) | Direct Cloudinary upload supports up to 10 MB |
| `MAX_TXT_BYTES` | Optional | Web, Worker | `2097152` (2 MB) | TXT upload cap |
| `MAX_PDF_PAGES` / `MAX_EXTRACTED_CHARS` | Optional | Worker | `500` / `2000000` | Extraction safety caps |

## AI, Embeddings & Vector Search

| Variable | Required | Process | Default / Placeholder | Notes |
|---|---|---|---|---|
| `EMBEDDING_PROVIDER` | Prod=`gemini` | Web, Worker | `mock` | `mock` refused in production |
| `GEMINI_API_KEY` | Prod Required | All | `""` | Used for embeddings & voice LLM |
| `GEMINI_EMBEDDING_MODEL` | Optional | Web, Worker | `gemini-embedding-2` | Must match `EMBEDDING_DIMS` |
| `EMBEDDING_DIMS` | Optional | Web, Worker | `768` | Must match Atlas `chunk_vector_index` |
| `LLM_PROVIDER` | Prod=`gemini` | Agent | `mock` | Voice LLM provider |
| `GEMINI_LLM_MODEL` | Optional | Agent | `""` | Optional model override |
| `STT_PROVIDER` / `TTS_PROVIDER` | Prod=`sarvam` | Agent | `mock` | Voice speech providers |
| `SARVAM_API_KEY` | When `sarvam` | Agent | `""` | `saaras:v3` STT & `bulbul:v3` TTS |
| `VECTOR_STORE` | Prod=`atlas` | Web, Worker | `memory` | `atlas` uses `$vectorSearch` |
| `RETRIEVAL_MIN_SCORE` | Optional | Web | `0.65` | Cosine similarity cutoff |

## LiveKit & Voice Sessions

| Variable | Required | Process | Default / Placeholder | Notes |
|---|---|---|---|---|
| `LIVEKIT_URL` / `LIVEKIT_API_KEY` / `LIVEKIT_API_SECRET` | Voice Required | Web, Agent | `""` | `assertAgentEnv` enforces on agent |
| `AGENT_NAME` | Optional | Web, Agent | `VOXORA-agent` | Must match dispatch & worker |
| `INTERNAL_API_TOKEN` | Voice Required | Web, Agent | `""` | Min 32 chars; authenticates `/internal/v1/*` |
| `WEB_INTERNAL_URL` | Agent Required | Agent | `http://localhost:3000` | HTTPS Vercel URL in production |
| `DEFAULT_LANGUAGE` | Optional | Agent | `en-IN` | `en-IN`, `hi-IN`, or `mr-IN` |
| `TOKEN_TTL_SECONDS` / `MAX_SESSION_SECONDS` / `IDLE_TIMEOUT_SECONDS` / `TRANSCRIPT_RETENTION_DAYS` | Optional | Web, Agent | `600` / `900` / `120` / `30` | Session & retention timeouts |

## Email & OTP

| Variable | Required | Process | Default / Placeholder | Notes |
|---|---|---|---|---|
| `EMAIL_PROVIDER` | Optional | Web | `disabled` | `disabled`, `brevo`, or `smtp` |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_SECURE` | When enabled | Web | `smtp-relay.brevo.com` / `587` / `false` | TLS SMTP relay |
| `SMTP_USER` / `SMTP_PASS` / `EMAIL_FROM_NAME` / `EMAIL_FROM_ADDRESS` | When enabled | Web | `""` / `VOXORA` | Required when `EMAIL_PROVIDER != disabled` |

## Event-Driven Ingestion Dispatch (GitHub Actions)

| Variable | Required | Process | Default / Placeholder | Notes |
|---|---|---|---|---|
| `GITHUB_ACTIONS_TOKEN` | Prod Recommended | Web | `""` | Fine-grained GitHub PAT (`Actions: Read and write` on `IshanWankhede/VOXORA`) |
| `GITHUB_REPOSITORY` | Optional | Web | `IshanWankhede/VOXORA` | Target `owner/repo` for workflow dispatch |
| `GITHUB_INGEST_WORKFLOW` | Optional | Web | `ingest-worker.yml` | Workflow filename or ID |
| `GITHUB_INGEST_REF` | Optional | Web | `main` | Branch ref passed to `workflow_dispatch` |
