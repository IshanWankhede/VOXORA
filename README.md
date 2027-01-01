<div align="center">
  <img src="public/images/voxora-icon.svg" alt="VOXORA Logo" width="72" height="72" />
  <h1>VOXORA</h1>
  <p><strong>YOUR DOCUMENTS. YOUR VOICE. YOUR INTELLIGENCE.</strong></p>
  <p>
    A browser-based, document-grounded, multilingual AI voice assistant powered by LiveKit WebRTC,
    MongoDB Atlas Vector Search, Upstash Redis, Cloudinary, and an interactive Three.js 3D character.
  </p>

  <p>
    <a href="#project-overview">Overview</a> •
    <a href="#features">Features</a> •
    <a href="#architecture">Architecture</a> •
    <a href="#installation-and-setup">Setup</a> •
    <a href="#running-the-project">Running</a> •
    <a href="docs/README.md">Documentation</a>
  </p>
</div>

---

## Project Overview

**VOXORA** turns static documents into real-time, spoken conversations directly in the browser — with no telephone numbers, SIP trunks, or external dialers required.

### Problem Statement
Teams and individuals store critical policies, manuals, and reports inside static PDF, DOCX, and TXT files. Searching through long documents manually is slow, and generic AI chatbots often hallucinate answers or mix information across unrelated files.

### Solution
VOXORA lets authenticated users upload documents, process them into versioned 768-dimensional vector chunks in **MongoDB Atlas**, select 1 to 5 ready documents, and talk to them in real time over **LiveKit WebRTC**. Every answer is strictly grounded in the selected documents via **MongoDB Atlas Vector Search** (`$vectorSearch`), returning verifiable source citations and page references while supporting **English (`en-IN`)**, **Hindi (`hi-IN`)**, **Marathi (`mr-IN`)**, and natural code-mixing.

### Target Use Cases
- Internal policy, SOP, and compliance Q&A over uploaded company handbooks.
- Studying and querying technical documentation, research papers, or legal contracts by voice.
- Multilingual customer or employee self-service portals in Indian English, Hindi, and Marathi.

---

## Features

- **Document Uploads & Management**
  - Upload **PDF**, **DOCX**, and **TXT** files with magic-byte signature verification, ZIP-bomb protection (for DOCX), and SHA-256 per-user deduplication.
  - Persistent cloud file storage via **Cloudinary** (authenticated private `raw` assets) or local disk storage (`STORAGE_PROVIDER=local|cloudinary`).
  - Reprocess, download, inspect chunks, and delete documents with cascade cleanup.
- **Document Processing & RAG**
  - Isolated `worker_threads` extraction (`pdf-parse`, `mammoth`, UTF-8), Unicode NFC normalization, and sentence/heading-aware chunking (`1600` target chars, `200` overlap, `4000` hard max, Devanagari `।` support).
  - **Google Gemini** embeddings (`gemini-embedding-2`, `768` dimensions) stored in `documentchunks`.
  - **MongoDB Atlas Vector Search** (`$vectorSearch` on `chunk_vector_index` with `cosine` similarity and pre-filtering on `userId`, `documentId`, and `version`), plus an exact in-memory cosine fallback for local/test use.
  - Document-grounded responses with `S1..Sn` source citations, document names, chunk indexes, and page numbers.
- **Browser-Based Multilingual Voice**
  - Real-time WebRTC audio rooms powered by **LiveKit** (`livekit-client`, `livekit-server-sdk`, `@livekit/agents`, Silero VAD).
  - Multilingual speech-to-text and text-to-speech via **Sarvam AI** (`saaras:v3`, `bulbul:v3`) and **Gemini** LLM, supporting `auto`, `en-IN`, `hi-IN`, and `mr-IN` with barge-in interruption and live `lk.transcription` streaming.
  - Persisted conversation history with source metadata and configurable TTL retention.
  - Interactive **Three.js** audio-reactive 3D character with GSAP + Lenis UI motion.
- **Authentication, Security & Distributed Infrastructure**
  - Unified `users` collection supporting `user` and `admin` roles, Argon2id password hashing, and an explicit CLI admin bootstrap (`npm run create-admin`).
  - **Email OTP** registration verification and **forgot-password OTP** flow (via Brevo / SMTP), plus account lockout after 5 failed logins.
  - **Stateless JWT + Rotating Refresh Tokens**: Short-lived `HttpOnly` JWT access cookies (`voxora.at`, default 15 min) paired with SHA-256 hashed refresh tokens (`voxora.rt`, default 7 days) in MongoDB Atlas (`refreshtokens`), automatic rotation, reuse-attack family revocation, and transparent SSR + client-side refresh.
  - **Double-submit CSRF** protection (`voxora.csrf` + `X-CSRF-Token`), Helmet CSP, and `Permissions-Policy: microphone=(self)`.
  - **Upstash Redis** distributed rate limiting (atomic Lua scripts across OTP, login, uploads, AI search, and voice sessions) and user-isolated caching (dashboard analytics and retrieval results).

---

## Architecture

```mermaid
flowchart LR
    Browser["Browser (EJS · Vanilla JS · Three.js · livekit-client)"] -->|HTTPS + HttpOnly JWT/CSRF Cookies| Web["Express Web Server (src/server.js / api/index.js)"]
    Browser <-->|WSS Signaling + WebRTC Audio| LiveKit["LiveKit Server"]
    Worker["LiveKit Agent Worker (agent/index.js)"] <-->|WebSocket + WebRTC Audio| LiveKit
    Worker -->|Internal HTTP + Bearer Token| Web
    Web -->|Mongoose + $vectorSearch| Atlas["MongoDB Atlas (voxora)"]
    Web -->|Distributed Rate Limits & Cache| Redis["Upstash Redis"]
    Web -->|Private Raw Assets| Cloud["Cloudinary"]
    Web -->|Embeddings & Grounded LLM| Gemini["Google Gemini API"]
    Worker -->|LLM| Gemini
    Worker -->|STT & TTS| Sarvam["Sarvam AI API"]
    Web -->|Room & Token Minting| LiveKit
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for detailed component flows and sequence diagrams.

---

## Technology Stack

| Layer | Technologies |
|---|---|
| **Frontend** | EJS (`7.0.2`), HTML5, CSS3, Vanilla JavaScript, Three.js (`0.170.0`), GSAP (`3.12.7`), Lenis (`1.3.11`) |
| **Backend** | Node.js (`>=22.0.0`), Express (`5.3.0`, CommonJS), Zod (`4.6.7`), Multer (`2.5.0`), Pino (`10.4.0`), Nodemailer (`11.2.0`) |
| **Database & Cache** | MongoDB Atlas, Mongoose (`9.13.4`), MongoDB Atlas Vector Search, Upstash Redis (`@upstash/redis`) |
| **AI & Document Processing** | `@google/genai` (`3.9.0`, `gemini-embedding-2`, Gemini LLM), `pdf-parse` (`2.4.5`), `mammoth` (`1.13.1`), `yauzl` (`3.4.0`) |
| **Voice Infrastructure** | `livekit-server-sdk` (`2.20.2`), `livekit-client` (`2.26.3`), `@livekit/agents` (`1.12.0`), `@livekit/agents-plugin-google`, `@livekit/agents-plugin-sarvam`, `@livekit/agents-plugin-silero` |
| **Storage** | Cloudinary (`cloudinary`), local disk adapter (`src/adapters/storage/localStorage.js`) |
| **Security** | `jsonwebtoken`, `argon2` (`0.45.2`), `helmet` (`9.0.0`), `express-rate-limit` (`8.7.6`), double-submit CSRF |
| **Deployment & Testing** | Vercel (`vercel.json`, `api/index.js`), systemd + Caddy (`deploy/`), `node:test`, `supertest`, `mongodb-memory-server`, ESLint (`10.16.0`) |

---

## Installation and Setup

1. **Prerequisites**
   - Node.js `>=22.0.0`
   - A **MongoDB Atlas** cluster (database `voxora`)
   - An **Upstash Redis** database (optional for local dev, recommended for distributed rate limiting/caching)
   - **Cloudinary**, **Google Gemini**, **LiveKit**, **Sarvam AI**, and **Brevo/SMTP** credentials (mock providers are available for local offline testing)

2. **Clone and install dependencies**
   ```bash
   git clone <your-repo-url>
   cd VOXORA
   npm ci
   ```

3. **Configure environment variables**
   ```bash
   cp .env.example .env
   ```
   Fill in `.env` with your MongoDB Atlas `MONGODB_URI`, `JWT_ACCESS_SECRET`, and service credentials. Never commit `.env`.

4. **Initialize MongoDB Atlas indexes and Vector Search**
   ```bash
   npm run db:indexes
   npm run db:vector-index
   ```

5. **Create the initial admin account (optional)**
   Set `ADMIN_NAME`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD` (min 12 chars) in `.env`, then run:
   ```bash
   npm run create-admin
   ```

---

## Environment Variables

All environment variables are validated at startup via Zod in [src/config/env.js](src/config/env.js). See [docs/ENVIRONMENT.md](docs/ENVIRONMENT.md) for the complete reference and [.env.example](.env.example) for a clean setup template.

Key variables:
- **Core:** `NODE_ENV`, `PORT`, `APP_BASE_URL`, `MONGODB_URI`
- **Auth:** `JWT_ACCESS_SECRET`, `JWT_ACCESS_TTL_SECONDS`, `JWT_REFRESH_TTL_SECONDS`
- **Email/OTP:** `EMAIL_PROVIDER`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM_NAME`, `EMAIL_FROM_ADDRESS`
- **Redis:** `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`
- **Storage:** `STORAGE_PROVIDER`, `STORAGE_DIR`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `CLOUDINARY_FOLDER`
- **AI & RAG:** `EMBEDDING_PROVIDER`, `LLM_PROVIDER`, `STT_PROVIDER`, `TTS_PROVIDER`, `GEMINI_API_KEY`, `GEMINI_EMBEDDING_MODEL`, `GEMINI_LLM_MODEL`, `SARVAM_API_KEY`, `VECTOR_STORE`, `EMBEDDING_DIMS`, `RETRIEVAL_MIN_SCORE`
- **Voice:** `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `AGENT_NAME`, `INTERNAL_API_TOKEN`, `WEB_INTERNAL_URL`

---

## Running the Project

```bash
# Start web server (development with watch)
npm run dev:web

# Start LiveKit agent worker (development)
npm run dev:agent

# Start web server & agent (production)
npm run start:web
npm run start:agent

# Health & database utilities
npm run db:health
npm run redis:health
npm run db:indexes
npm run db:vector-index
npm run create-admin

# Lint and test suite
npm run lint
npm test
```

---

## Project Structure

```text
VOXORA/
├── agent/                  # LiveKit voice agent worker, providers (Gemini, Sarvam, Silero), tools
├── api/                    # Vercel serverless entrypoint (api/index.js)
├── deploy/                 # Caddyfile and systemd unit files (voxora-web, voxora-agent)
├── docs/                   # Architecture, auth, database, RAG, API, infra, and deployment docs
├── public/                 # Static CSS, Three.js character, GSAP/Lenis, and Vanilla JS clients
├── scripts/                # CLI scripts (create-admin, db-health, redis-health, db-indexes, create-vector-index)
├── shared/                 # Shared prompts and multilingual conversation templates
├── src/
│   ├── adapters/           # Embedding, LLM, LiveKit, Storage (local/Cloudinary), Vector (atlas/memory)
│   ├── config/             # Zod env loader, MongoDB connection, Upstash Redis client
│   ├── controllers/        # Auth, document, knowledge, page, and voice session controllers
│   ├── jobs/               # Background ingestion worker and stale session cleanup job
│   ├── middleware/         # JWT auth, CSRF, rate limiting, validation, service auth, error handling
│   ├── models/             # Mongoose schemas (User, RefreshToken, Document, DocumentChunk, VoiceSession, ...)
│   ├── routes/             # Express pages, /api/v1/*, /internal/v1/*, /webhooks/livekit, health endpoints
│   ├── services/           # Business logic (auth, jwt, otp, cache, document, retrieval, voiceSession, email)
│   ├── utils/              # AppError, asyncHandler, cookies, fileSignature, logger
│   └── views/              # EJS layouts, pages, and partials
├── tests/                  # Unit, API, integration, security, and RAG evaluation suites
├── .env.example            # Safe environment template
├── package.json            # Dependencies and npm scripts
└── vercel.json             # Vercel serverless routing configuration
```

---

## Security

- **Authentication:** Short-lived `HttpOnly` JWT access cookies (`voxora.at`), SHA-256 hashed rotating refresh tokens (`voxora.rt`) in MongoDB Atlas, reuse-attack family revocation, and Argon2id password hashing.
- **CSRF & Headers:** Double-submit `HttpOnly` CSRF cookie (`voxora.csrf`) with timing-safe `X-CSRF-Token` / `_csrf` verification, Helmet CSP, and `Permissions-Policy: microphone=(self)`.
- **Data & AI Isolation:** Every document, chunk, and voice session query enforces `userId` ownership; `$vectorSearch` pre-filters `userId`, `documentId`, and `activeVersion`; retrieved text is wrapped in `<untrusted_document_context>` delimiters.
- **Rate Limiting:** Atomic Upstash Redis rate limits on login, OTP send/verify, password reset, uploads, AI search, and voice session creation.

See [docs/SECURITY.md](docs/SECURITY.md) for the full threat model.

---

## Deployment

- **Web Server (Vercel Serverless):** Configured via [vercel.json](vercel.json) and [api/index.js](api/index.js), backed by **MongoDB Atlas** (`VECTOR_STORE=atlas`), **Upstash Redis**, and **Cloudinary** (`STORAGE_PROVIDER=cloudinary`).
- **LiveKit Agent & Ingestion Worker:** Long-running processes (`npm run start:agent`, `npm run start:worker`) hosted via Docker or a persistent Node.js host.

### Docker Deployment

**Prerequisites:** Docker Engine (`>=24`) and Docker Compose (`v2+`), plus a configured `.env` file (with `STORAGE_PROVIDER=cloudinary`, `VECTOR_STORE=atlas`, and `JWT_ACCESS_SECRET` set).

```bash
# Validate compose configuration and build images (node:22-bookworm-slim)
docker compose config --quiet
docker compose build

# Start all services (web, worker, agent) in detached mode
docker compose up -d

# Check status and logs
docker compose ps
docker compose logs -f web worker agent

# Run or restart an individual service
docker compose up -d web
docker compose restart worker
docker compose restart agent

# Stop and remove containers/network
docker compose down
```

**Troubleshooting:**
- Ensure `WEB_INTERNAL_URL=http://web:3000` is used inside Docker Compose (already configured in [docker-compose.yml](docker-compose.yml)) rather than `localhost`.
- Ensure `STORAGE_PROVIDER=cloudinary` and `VECTOR_STORE=atlas` are set when running in production mode.
- The `node:22-bookworm-slim` base image is required for native `argon2` and `onnxruntime-node` bindings.

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for full details.

---

## Roadmap

- Complete end-to-end production deployment verification on Vercel + dedicated LiveKit agent worker host.
- Add automated Playwright browser tests for the JWT refresh and voice UI flows.
- Expand admin management views for workspace user/document oversight.
