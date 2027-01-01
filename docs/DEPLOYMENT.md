# Deployment Guide

VOXORA deploys as two separate components:
1. **Web Server** (`api/index.js` on Vercel serverless, or `src/server.js` on a Node.js host).
2. **LiveKit Agent Worker** (`agent/index.js` on a persistent Node.js host such as Railway, Render, Fly.io, or a Linux VM with `deploy/voxora-agent.service`).

---

## 1. Managed Service Setup

### MongoDB Atlas (Completed in Dev)
- Cluster: `voxora-cluster`, database: `voxora`.
- Create standard Mongoose indexes and the Atlas Vector Search index (`chunk_vector_index`, 768 dims, cosine):
  ```bash
  npm run db:indexes
  npm run db:vector-index
  ```

### Upstash Redis (Completed in Dev)
- Create an Upstash Redis database and configure `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`.
- Verify connectivity: `npm run redis:health` or `GET /health/redis`.

### Cloudinary (Configured)
- Set `STORAGE_PROVIDER=cloudinary`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, and `CLOUDINARY_FOLDER=voxora/documents`.

---

## 2. Vercel Web Deployment

Configured via [vercel.json](../vercel.json) (routes all requests to [api/index.js](../api/index.js)).

### Required Vercel Environment Variables
- **App:** `NODE_ENV=production`, `APP_BASE_URL=https://your-domain.vercel.app`
- **Database & Vector:** `MONGODB_URI`, `VECTOR_STORE=atlas`, `EMBEDDING_DIMS=768`, `RETRIEVAL_MIN_SCORE=0.65`
- **Auth:** `JWT_ACCESS_SECRET` (strong random ≥ 32 chars), `JWT_ACCESS_TTL_SECONDS=900`, `JWT_REFRESH_TTL_SECONDS=604800`
- **Redis:** `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`
- **Cloudinary:** `STORAGE_PROVIDER=cloudinary`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `CLOUDINARY_FOLDER=voxora/documents`
- **AI:** `EMBEDDING_PROVIDER=gemini`, `LLM_PROVIDER=gemini`, `GEMINI_API_KEY`, `GEMINI_EMBEDDING_MODEL=gemini-embedding-2`, `GEMINI_LLM_MODEL`
- **Email/OTP:** `EMAIL_PROVIDER=brevo`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM_NAME`, `EMAIL_FROM_ADDRESS`
- **LiveKit:** `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `AGENT_NAME=voxora-agent`, `INTERNAL_API_TOKEN`

---

## 3. LiveKit Agent Worker Hosting

The LiveKit agent (`npm run start:agent`) maintains persistent WebSocket/WebRTC connections and cannot run on Vercel serverless. Host it on a persistent Node.js ≥ 22 runtime (or Linux systemd using `deploy/voxora-agent.service`) with:
- `NODE_ENV=production`
- `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `AGENT_NAME`
- `INTERNAL_API_TOKEN` (must match Vercel), `WEB_INTERNAL_URL` (your deployed `APP_BASE_URL`)
- `LLM_PROVIDER=gemini`, `GEMINI_API_KEY`, `GEMINI_LLM_MODEL`
- `STT_PROVIDER=sarvam`, `TTS_PROVIDER=sarvam`, `SARVAM_API_KEY`

---

## 4. Health Checks & Verification

- `GET /healthz` — process liveness
- `GET /readyz` — MongoDB Atlas connectivity
- `GET /health/redis` — Upstash Redis connectivity

**Deployment Status:** Local Atlas, Vector Search (`chunk_vector_index`), Upstash Redis, JWT auth, and admin bootstrap are verified. Production deployment to Vercel and the dedicated LiveKit worker host are pending final environment setup on those platforms.
