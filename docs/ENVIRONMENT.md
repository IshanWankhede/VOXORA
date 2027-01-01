# Environment Variables Reference

Template: [.env.example](../.env.example). All variables are validated at startup in [src/config/env.js](../src/config/env.js) using Zod; values are never printed in error messages or logs. Every variable below is **server-only** (none are bundled into `public/` frontend JavaScript).

| Variable | Process | Required | Example / Default | Where to Obtain |
|---|---|---|---|---|
| `NODE_ENV` | Both | Optional (`development`) | `development` / `production` | Runtime setting |
| `PORT` | Web | Optional (`3000`) | `3000` | Runtime setting |
| `APP_BASE_URL` | Web | Optional (`http://localhost:3000`) | `https://voxora.example.com` | Your web host URL |
| `LOG_LEVEL` | Both | Optional (`info` / `silent` in test) | `info` | Pino log level |
| `MONGODB_URI` | Web / CLI | Required in prod & CLI | `mongodb+srv://USER:PASS@voxora-cluster...` | MongoDB Atlas |
| `JWT_ACCESS_SECRET` | Web | Required in prod (min 16 chars) | 32+ char random secret | `openssl rand -hex 32` |
| `JWT_ACCESS_TTL_SECONDS` | Web | Optional (`900`) | `900` | Auth policy |
| `JWT_REFRESH_TTL_SECONDS` | Web | Optional (`604800`) | `604800` | Auth policy |
| `EMAIL_PROVIDER` | Web | Optional (`disabled`) | `disabled` / `brevo` / `smtp` | Email provider |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE` | Web | When `EMAIL_PROVIDER != disabled` | `smtp-relay.brevo.com`, `587`, `false` | Brevo / SMTP dashboard |
| `SMTP_USER`, `SMTP_PASS` | Web | When `EMAIL_PROVIDER != disabled` | SMTP credentials | Brevo / SMTP dashboard |
| `EMAIL_FROM_NAME`, `EMAIL_FROM_ADDRESS` | Web | `EMAIL_FROM_ADDRESS` when email enabled | `VOXORA`, `no-reply@example.com` | Verified sender |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Web | Optional (both required together) | `https://....upstash.io`, token | Upstash Console |
| `STORAGE_PROVIDER`, `STORAGE_DIR` | Web | Optional (`local`, `./storage`) | `cloudinary` in prod | Storage config |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Web | When `STORAGE_PROVIDER=cloudinary` | Cloudinary credentials | Cloudinary Console |
| `CLOUDINARY_FOLDER` | Web | Optional (`voxora/documents`) | `voxora/documents` | Cloudinary folder |
| `EMBEDDING_PROVIDER`, `LLM_PROVIDER`, `STT_PROVIDER`, `TTS_PROVIDER` | Web / Agent | Non-`mock` in prod | `gemini`, `gemini`, `sarvam`, `sarvam` | Provider config |
| `GEMINI_API_KEY`, `GEMINI_EMBEDDING_MODEL`, `GEMINI_LLM_MODEL` | Web / Agent | When `gemini` selected | Key, `gemini-embedding-2`, Flash model ID | Google AI Studio |
| `SARVAM_API_KEY` | Agent | When `sarvam` selected | API key | Sarvam AI Console |
| `VECTOR_STORE`, `EMBEDDING_DIMS`, `RETRIEVAL_MIN_SCORE` | Web | Optional (`memory`, `768`, `0.65`) | `atlas`, `768`, `0.65` | RAG config |
| `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` | Both | Required for voice | `wss://....livekit.cloud`, key, secret | LiveKit Cloud |
| `AGENT_NAME` | Both | Optional (`voxora-agent`) | `voxora-agent` | LiveKit dispatch |
| `INTERNAL_API_TOKEN` | Both | Required for agent (min 32 chars) | 64-char hex secret | `openssl rand -hex 32` |
| `WEB_INTERNAL_URL` | Agent | Optional (`http://localhost:3000`) | `https://voxora.example.com` | Web server URL |
| `DEFAULT_LANGUAGE`, `TOKEN_TTL_SECONDS`, `MAX_SESSION_SECONDS`, `IDLE_TIMEOUT_SECONDS`, `TRANSCRIPT_RETENTION_DAYS` | Both | Optional (`en-IN`, `600`, `900`, `120`, `30`) | Defaults | Voice limits |
| `MAX_UPLOAD_BYTES`, `MAX_PDF_BYTES`, `MAX_DOCX_BYTES`, `MAX_TXT_BYTES`, `MAX_PDF_PAGES`, `MAX_EXTRACTED_CHARS` | Web | Optional | `10485760`, `2097152`, `500`, `2000000` | Upload/extraction bounds |
| `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` | CLI | Only for `npm run create-admin` | Name, email, min 12-char password | Admin bootstrap |
