<div align="center">
  <img src="public/images/voxora-icon.svg" alt="VOXORA Logo" width="72" height="72" />
  <h1>VOXORA</h1>
  <p><strong>YOUR DOCUMENTS. YOUR VOICE. YOUR INTELLIGENCE.</strong></p>
  <p>
    A browser-based, document-grounded, multilingual AI voice assistant powered by LiveKit WebRTC,
    Retrieval-Augmented Generation (RAG), and an interactive audio-reactive Three.js 3D character.
  </p>

  <p>
    <img src="https://img.shields.io/badge/Node.js-22%2B-000000?style=flat-square&logo=nodedotjs&logoColor=white" alt="Node.js 22+" />
    <img src="https://img.shields.io/badge/Express-5.x-000000?style=flat-square&logo=express&logoColor=white" alt="Express 5" />
    <img src="https://img.shields.io/badge/MongoDB-Mongoose_9-000000?style=flat-square&logo=mongodb&logoColor=white" alt="MongoDB" />
    <img src="https://img.shields.io/badge/LiveKit-WebRTC_%26_Agents-000000?style=flat-square" alt="LiveKit WebRTC" />
    <img src="https://img.shields.io/badge/Three.js-0.170-000000?style=flat-square&logo=threedotjs&logoColor=white" alt="Three.js" />
    <img src="https://img.shields.io/badge/Gemini-LLM_%26_Embeddings-000000?style=flat-square&logo=googlegemini&logoColor=white" alt="Google Gemini" />
    <img src="https://img.shields.io/badge/Sarvam_AI-STT_%26_TTS-000000?style=flat-square" alt="Sarvam AI" />
  </p>

  <p>
    <a href="#overview">Overview</a> •
    <a href="#key-features">Features</a> •
    <a href="#architecture">Architecture</a> •
    <a href="#getting-started">Getting Started</a> •
    <a href="docs/README.md">Documentation</a>
  </p>
</div>

---

## Overview

**VOXORA** turns static documents into real-time, spoken conversations directly in the browser—with no telephone numbers, SIP trunks, or external dialers required.

An administrator uploads **PDF**, **DOCX**, or **TXT** files, selects 1 to 5 processed documents, and starts a WebRTC voice session. VOXORA retrieves relevant passages from only the selected documents and responds in **English**, **Hindi**, **Marathi**, or **Hinglish**, while an interactive Three.js 3D character reacts in real time to live speech audio.

### Why VOXORA?
- **Strictly Grounded:** Answers are constrained to the user-selected documents via scoped vector search, with explicit refusal when information is absent.
- **Multilingual Indian Voice Support:** Automatic and explicit language switching across `en-IN`, `hi-IN`, `mr-IN`, and natural Hinglish/Marathi-English code-mixing.
- **Browser-Native WebRTC:** Low-latency audio via LiveKit with explicit agent dispatch, barge-in interruption, and real-time transcripts.
- **Editorial Monochrome UI:** Server-rendered EJS interface with dark/light themes, Mango Grotesque & Geist typography, GSAP + Lenis motion, and a floating dock.

---

## Key Features

- **Document Intelligence Pipeline**
  - Upload and validate **PDF**, **DOCX**, and **TXT** files (magic-byte checks, ZIP-bomb protection, SHA-256 deduplication).
  - Isolated `worker_threads` text extraction, Unicode NFC normalization, sentence-aware chunking (including Devanagari `।`), and 768-dimensional embeddings.
  - Scoped vector retrieval via **MongoDB Atlas Vector Search** or an in-memory cosine fallback for local development.
- **Real-Time Voice & Agent Runtime**
  - Dedicated `@livekit/agents` worker process (`agent/`) communicating with the Express web server (`src/`) over authenticated internal HTTP APIs.
  - LiveKit **barge-in interruption**, idle/max-duration timers, silence prompts, and graceful reconnection.
  - Real-time `lk.transcription` streaming and persisted conversation history with source citations (`documentId`, `chunkIndex`, `page`).
- **Interactive 3D Character & Motion UI**
  - **Three.js** depth-displaced 3D Scarf Character (`public/js/three/`) with eye-blink shaders, pointer tracking, click reactions, and real-time LiveKit audio-reactive mouth/head animation.
  - **GSAP** signature first-load intro, **Lenis** smooth scrolling, custom contextual cursor, `Ctrl+K` command palette, and floating bottom dock.
- **Security & Operations**
  - `argon2` password hashing, MongoDB-backed `express-session` (`dc.sid`), `csrf-sync` CSRF protection, Helmet CSP, `Permissions-Policy: microphone=(self)`, and rate limiting.
  - Prompt-injection delimiting (`<untrusted_document_context>`) and strict tool allowlisting (`search_documents`, `end_session`).

---

## Screenshots

> **Note:** Genuine runtime screenshots have not yet been captured in the repository. Before publishing the repository, capture and add screenshots of the running application under `docs/assets/` for:
> - **Overview Dashboard** (`/`) — Metrics, 14-day session activity, and monochrome editorial layout
> - **Document Library & Upload** (`/documents`, `/documents/upload`) — Processing states and preview
> - **Live Voice Session** (`/voice`) — Full-screen Three.js 3D character, waveform, and floating voice dock
> - **Conversation History** (`/history`, `/history/:id`) — Card-based session archive and cited transcripts
> - **Settings** (`/settings`) — Password management, privacy notice, and light/dark theme

---

## Architecture

VOXORA separates web/data responsibilities from real-time media processing across two Node.js processes:

```mermaid
flowchart LR
    B[User Browser<br/>EJS · Three.js · livekit-client] -->|HTTPS / Sessions / Uploads| W[Express Web Server<br/>src/server.js]
    B <-->|WSS Signaling + WebRTC Audio| LK[LiveKit Server<br/>Cloud or Self-Hosted]
    A[LiveKit Agent Worker<br/>agent/index.js] <-->|WebSocket + WebRTC Audio| LK
    A -->|Internal HTTP + Bearer Token| W
    W --> DB[(MongoDB<br/>Mongoose + Vector Search)]
    W -->|Embeddings & Grounded LLM| G[Google Gemini API]
    A -->|LLM| G
    A -->|STT & TTS| S[Sarvam AI API]
    W -->|Room & Token API| LK
```

- **Express Web Server (`src/`)**: Handles authentication, dashboard views, document upload/ingestion worker, MongoDB persistence, vector retrieval, LiveKit token minting, and webhooks. Audio never passes through Express.
- **LiveKit Agent Worker (`agent/`)**: Joins rooms via explicit `RoomAgentDispatch`, runs VAD + STT + LLM + TTS, enforces language policy, calls `POST /internal/v1/sessions/:sessionId/search`, and persists transcripts/events.

---

## Technology Stack

| Category | Technologies |
|---|---|
| **Frontend** | EJS, HTML5, CSS3 (Custom Properties, Dark/Light Themes), Vanilla JavaScript, Mango Grotesque, Geist, Geist Mono |
| **3D & Motion** | Three.js (`0.170.0`), GSAP (`3.12.7`) + ScrollTrigger, Lenis (`1.3.11`) |
| **Backend** | Node.js (`>=22.0.0`), Express (`5.3.0`, CommonJS), Zod, Multer, Pino, Helmet, `csrf-sync`, `express-rate-limit`, `argon2` |
| **Database** | MongoDB, Mongoose (`9.13.4`), `connect-mongo`, MongoDB Atlas Vector Search (with in-memory fallback) |
| **Voice Infrastructure** | LiveKit Server SDK (`2.20.2`), LiveKit Client (`2.26.3`), `@livekit/agents` (`1.12.0`), `@livekit/agents-plugin-silero` |
| **AI & RAG** | Google `@google/genai` (`gemini-embedding-2` + Gemini LLM), Sarvam AI (`saaras:v3` STT, `bulbul:v3` TTS), `pdf-parse`, `mammoth`, `yauzl` |
| **Testing & Tooling** | `node:test`, `supertest`, `mongodb-memory-server`, ESLint (`10.x`) |

---

## Project Structure

```text
VOXORA/
├── agent/                  # LiveKit agent worker (entry, turn handlers, tools, STT/TTS/LLM providers)
├── deploy/                 # Production systemd unit templates and Caddyfile
├── docs/                   # Architecture, API, database, security, RAG, UI/UX, and runbooks
├── public/                 # Static CSS, fonts, SVG brand assets, Three.js character, and voice UI scripts
├── reference/              # Original design & 3D character reference files
├── scripts/                # CLI utilities (admin:create, db:indexes, create-vector-index, eval, backup/restore)
├── shared/                 # Pure CommonJS shared by web & agent (prompts, language detection, conversation rules)
├── src/                    # Express web application
│   ├── adapters/           # Embedding, LLM, vector store, local storage, and LiveKit adapters
│   ├── config/             # Zod environment validation and MongoDB connection
│   ├── controllers/        # Thin HTTP request handlers
│   ├── jobs/               # Background ingestion worker and session cleanup job
│   ├── middleware/         # Auth, service auth, CSRF, rate limiting, validation, error handling
│   ├── models/             # Mongoose schemas (Admin, Document, DocumentChunk, VoiceSession, etc.)
│   ├── routes/             # Page, API v1, internal v1, and LiveKit webhook routes
│   ├── services/           # Business logic, extraction workers, chunking, retrieval, voice sessions
│   ├── utils/              # AppError, asyncHandler, fileSignature, Pino logger
│   └── views/              # EJS layouts, pages, and partials
├── tests/                  # Unit, API, integration, security, eval, and E2E specs
├── .env.example            # Environment variable template
├── CONTRIBUTING.md         # Contribution guidelines
└── package.json            # Dependencies and npm scripts
```

---

## Getting Started

### Prerequisites
- **Node.js** `>= 22.0.0`
- **MongoDB** (MongoDB Atlas free cluster for `$vectorSearch`, or local MongoDB with `VECTOR_STORE=memory`)
- **LiveKit** (LiveKit Cloud project or local `livekit-server --dev`)

### 1. Clone and Install
```bash
git clone <your-repository-url>
cd VOXORA
npm ci
```

### 2. Configure Environment
```bash
cp .env.example .env
```
Edit `.env` and fill in `MONGODB_URI`, `SESSION_SECRET`, `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, and `INTERNAL_API_TOKEN` (32+ byte random hex).

To generate a secure `INTERNAL_API_TOKEN`:
```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

> For local offline testing without external AI keys, leave `EMBEDDING_PROVIDER=mock`, `LLM_PROVIDER=mock`, `STT_PROVIDER=mock`, `TTS_PROVIDER=mock`, and `VECTOR_STORE=memory`.

### 3. Initialize Database & Admin User
```bash
npm run db:indexes
npm run admin:create
```
If using MongoDB Atlas Vector Search (`VECTOR_STORE=atlas`), also create the vector index:
```bash
node scripts/create-vector-index.js
```

### 4. Start Services
In separate terminals:
```bash
# Terminal 1: Start local LiveKit server (if not using LiveKit Cloud)
livekit-server --dev

# Terminal 2: Start Express web server
npm run dev:web

# Terminal 3: Start LiveKit agent worker
npm run dev:agent
```

Open **`http://localhost:3000`** in your browser (`localhost` is treated as a secure context for microphone access).

### Verification Commands
```bash
npm test       # Runs unit, API, integration, and security tests (mocked providers)
npm run lint   # Runs ESLint across the repository
```

---

## Environment Configuration

All variables are validated at startup in [`src/config/env.js`](src/config/env.js). See [`.env.example`](.env.example) and [docs/ENVIRONMENT.md](docs/ENVIRONMENT.md) for the complete reference.

| Group | Variables | Notes |
|---|---|---|
| **Web Server** | `NODE_ENV`, `PORT`, `APP_BASE_URL`, `LOG_LEVEL`, `MONGODB_URI`, `SESSION_SECRET` | `MONGODB_URI` and `SESSION_SECRET` required in production |
| **LiveKit & Agent** | `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `AGENT_NAME`, `INTERNAL_API_TOKEN`, `WEB_INTERNAL_URL` | `INTERNAL_API_TOKEN` (min 32 chars) shared by web and agent |
| **AI Providers** | `EMBEDDING_PROVIDER`, `LLM_PROVIDER`, `STT_PROVIDER`, `TTS_PROVIDER`, `GEMINI_API_KEY`, `GEMINI_EMBEDDING_MODEL`, `GEMINI_LLM_MODEL`, `SARVAM_API_KEY` | Production refuses `mock` providers |
| **Storage & Limits** | `STORAGE_DIR`, `MAX_UPLOAD_BYTES`, `EMBEDDING_DIMS`, `VECTOR_STORE`, `RETRIEVAL_MIN_SCORE`, `DEFAULT_LANGUAGE`, `TOKEN_TTL_SECONDS`, `MAX_SESSION_SECONDS`, `IDLE_TIMEOUT_SECONDS`, `TRANSCRIPT_RETENTION_DAYS` | Sensible defaults provided |
| **Transactional Email** | `EMAIL_PROVIDER`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM_NAME`, `EMAIL_FROM_ADDRESS` | Set `EMAIL_PROVIDER=brevo` with Brevo SMTP credentials for verification and password reset emails |

---

## How It Works

1. **Authenticate:** Admin signs in via server-side session (`POST /api/v1/auth/login`) with `argon2` verification and CSRF protection.
2. **Upload & Ingest:** Admin uploads a PDF, DOCX, or TXT file (`POST /api/v1/documents`). The background worker extracts text in a `worker_threads` sandbox, normalizes Unicode (NFC), chunks text, and stores 768-d embeddings.
3. **Select & Start:** On `/voice`, the admin selects 1–5 `ready` documents and a language (`auto`, `en-IN`, `hi-IN`, `mr-IN`). The browser checks microphone access first (`getUserMedia`).
4. **Mint & Dispatch:** `POST /api/v1/sessions` creates a `pending` `VoiceSession` and mints a short-lived LiveKit JWT with `RoomAgentDispatch` metadata containing only `{ sessionId }`.
5. **Join & Activate:** Browser connects via `livekit-client` and publishes microphone audio. The LiveKit agent joins, fetches session context from `GET /internal/v1/sessions/:sessionId`, verifies room/participant identity, and activates the session.
6. **Converse & Retrieve:** User speech is transcribed (Sarvam STT), language policy resolves `en-IN`/`hi-IN`/`mr-IN`, and the LLM calls `search_documents({ query })`. Express scopes vector search strictly to the session's `userId` and `selectedDocumentIds`.
7. **Respond & Persist:** The agent speaks the grounded reply (Sarvam TTS), the Three.js character animates in sync with the audio stream, and messages/sources are persisted to MongoDB (`ConversationMessage`) for review in `/history`.

---

## Roadmap

### Implemented (Phases 01–20)
- [x] Express 5 web server, MongoDB/Mongoose models, and `argon2` admin authentication
- [x] PDF/DOCX/TXT upload validation, worker-thread extraction, chunking, and vector retrieval
- [x] Grounded RAG pipeline with prompt-injection defense and evaluation scripts
- [x] LiveKit WebRTC browser client, explicit agent dispatch, and Sarvam/Gemini voice pipeline
- [x] Multilingual detection and code-mixing (`en-IN`, `hi-IN`, `mr-IN`, Hinglish)
- [x] VOXORA monochrome UI, Mango Grotesque/Geist typography, GSAP intro, Lenis, custom cursor, floating dock, and Three.js audio-reactive 3D character
- [x] Unit, API, integration, and security test suites

### Planned / Next
- [ ] Live-key evaluation & latency benchmarking across Sarvam STT/TTS and Gemini (`RUN_LIVE_TESTS=1`)
- [ ] Cross-device mobile Safari/iOS WebRTC & WebGL verification
- [ ] Multi-user role management (architecture already scopes records by `userId`)
- [ ] Select and add an open-source `LICENSE` file before public release

---

## Contributing

Contributions are welcome! Please read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request, and ensure `npm test` and `npm run lint` pass.

---

## Security

VOXORA implements server-side sessions, CSRF tokens, strict CSP headers, rate limiting, file-signature validation, and prompt-injection delimiting. See [docs/SECURITY.md](docs/SECURITY.md) for the full security architecture and threat model.

**Reporting a Vulnerability:** Please do **not** open a public GitHub issue for security vulnerabilities or expose secrets/credentials. Contact the repository maintainer privately.

---

## License & Credits

No `LICENSE` file is currently included in this repository. **Select and add an explicit license** (e.g., MIT or Apache-2.0) before public distribution.

---

<div align="center">
  <strong>VOXORA</strong> — <em>Your documents. Your voice. Your intelligence.</em>
</div>
