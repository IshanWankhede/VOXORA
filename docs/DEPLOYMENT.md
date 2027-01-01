# Deployment Guide

## Current Production Status

| Component | Entrypoint | Current Status | Notes |
|---|---|---|---|
| **Web & APIs** | [api/index.js](file:///d:/Codes/Projects/VOXORA/api/index.js) (`vercel.json`) | **DEPLOYED** (`https://voxora-kohl.vercel.app`) | Vercel Hobby (`framework: null`, Express 5, `trust proxy: 1`) |
| **MongoDB Atlas + Vector Search** | `voxora` DB (`chunk_vector_index`) | **LIVE** | M0 Free Tier + `$vectorSearch` |
| **Upstash Redis, Cloudinary, Brevo, LiveKit Cloud** | Managed services | **LIVE** | Configured and active |
| **Ingestion & Cleanup Worker** | [scripts/worker.js](file:///d:/Codes/Projects/VOXORA/scripts/worker.js) | **Local Only (Cloud Pending)** | Runs locally (`npm run start:worker`); OCI VM not yet provisioned |
| **LiveKit Voice Agent** | [agent/index.js](file:///d:/Codes/Projects/VOXORA/agent/index.js) | **Local Only (Cloud Pending)** | Runs locally (`npm run start:agent`); OCI VM not yet provisioned |

> **Important:** OCI Always Free VM provisioning was blocked because international credit-card verification was unavailable. Therefore, the worker and LiveKit agent are **not** permanently hosted in the cloud yet. Documents uploaded on Vercel remain `queued` until a worker process (`npm run start:worker`) is running against the same `MONGODB_URI`, `CLOUDINARY_*`, and `GEMINI_API_KEY`.

---

## Why Three Separate Processes?

1. **Vercel Web/API (`api/index.js`):** Serverless functions handle HTTP requests and short-lived API calls. They **never** run `app.listen()` or persistent background polling loops (`ENABLE_EMBEDDED_WORKERS=false`), and Vercel Hobby enforces a **4.5 MB** request body limit (bypassed via signed direct-to-Cloudinary uploads).
2. **Persistent Ingestion Worker (`scripts/worker.js`):** Polls MongoDB every 2 seconds, downloads private Cloudinary files, runs `worker_threads` extraction, generates Gemini embeddings, and runs session cleanup.
3. **Persistent LiveKit Agent (`agent/index.js`):** Maintains a persistent WebSocket connection to LiveKit Cloud, runs Silero VAD (ONNX Runtime), Sarvam STT/TTS, and Gemini LLM, and posts transcripts/telemetry to `WEB_INTERNAL_URL`.

### Limitations of Running Workers Locally
- Document ingestion and live voice sessions stop whenever your local machine sleeps or shuts down.
- Local network interruptions affect LiveKit WebRTC/WebSocket stability and Atlas connectivity.

---

## Target Zero-Cost Cloud Topology (When Provisioned)

[deploy/oci/docker-compose.oci.yml](file:///d:/Codes/Projects/VOXORA/deploy/oci/docker-compose.oci.yml) is prepared to run `worker` and `agent` on an **Oracle Cloud Always Free `VM.Standard.A1.Flex`** (`linux/arm64`, 2 OCPUs, 12 GB RAM, no inbound ports opened):

1. Provision Ubuntu 24.04 Minimal ARM64 VM in `ap-hyderabad-1` or `ap-mumbai-1`.
2. Install Docker Engine + Compose plugin and configure `ufw` to deny all inbound ports.
3. Create `/opt/voxora/.env` (`chmod 600`) with Worker + Agent variables (pointing `WEB_INTERNAL_URL=https://voxora-kohl.vercel.app`).
4. Copy `deploy/oci/*` to `/opt/voxora/` and enable `voxora-update.timer` (`systemctl enable --now voxora-update.timer`) for automated digest-verified pulls from GHCR.
