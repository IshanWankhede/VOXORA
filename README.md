<div align="center">
  <img src="public/images/voxora-icon.svg" alt="VOXORA" width="72" height="72" />
  <h1>VOXORA</h1>
  <p><strong>YOUR DOCUMENTS. YOUR VOICE. YOUR INTELLIGENCE.</strong></p>
  <p>
    A multilingual, document-aware AI voice assistant that transforms your knowledge base into natural, real-time conversations.
  </p>

  <p>
    <a href="https://github.com/IshanWankhede/VOXORA/actions/workflows/ci.yml">
      <img src="https://github.com/IshanWankhede/VOXORA/actions/workflows/ci.yml/badge.svg" alt="CI" />
    </a>
    <a href="https://voxora-kohl.vercel.app">
      <img src="https://img.shields.io/badge/Vercel-Web%20Live-000000?style=flat&logo=vercel" alt="Vercel Web Live" />
    </a>
    <img src="https://img.shields.io/badge/Node.js-%3E%3D22.0.0-111111?style=flat&logo=node.js" alt="Node.js >= 22" />
    <img src="https://img.shields.io/badge/MongoDB-Atlas%20Vector%20Search-111111?style=flat&logo=mongodb" alt="MongoDB Atlas Vector Search" />
    <img src="https://img.shields.io/badge/LiveKit-WebRTC%20Agents-111111?style=flat" alt="LiveKit WebRTC" />
  </p>

  <p>
    <a href="#product-preview">Preview</a> &middot;
    <a href="#features">Features</a> &middot;
    <a href="#architecture">Architecture</a> &middot;
    <a href="#technology-stack">Tech Stack</a> &middot;
    <a href="#quick-start">Quick Start</a> &middot;
    <a href="docs/README.md">Documentation</a>
  </p>
</div>

---

**VOXORA** turns static PDF, DOCX, and TXT files into grounded, spoken conversations directly in the browser. Users upload documents to private cloud storage, index them into 768-dimensional vector chunks in **MongoDB Atlas**, select up to five ready documents, and speak in **English (`en-IN`)**, **Hindi (`hi-IN`)**, **Marathi (`mr-IN`)**, or natural code-mixing over **LiveKit WebRTC** — complete with source citations, page numbers, barge-in interruption, and a Three.js audio-reactive character.

> **Deployment Status Note:** The Express web/API application is live on **Vercel Hobby** (`https://voxora-kohl.vercel.app`). The persistent background ingestion worker (`scripts/worker.js`) and LiveKit voice agent (`agent/index.js`) are Dockerized and verified locally, with OCI Always Free deployment configuration prepared (`deploy/oci/`), pending VM provisioning.

---

## Product Preview

<div align="center">
  <table>
    <tr>
      <td align="center" width="50%">
        <img src="docs/assets/overview.png" alt="VOXORA Overview Dashboard" width="100%" />
        <br />
        <sub><strong>Overview Dashboard</strong> — Analytics, readiness status, and workspace navigation</sub>
      </td>
      <td align="center" width="50%">
        <img src="docs/assets/documents.png" alt="VOXORA Document Management" width="100%" />
        <br />
        <sub><strong>Document Management</strong> — Upload, filter, inspect chunks, and monitor ingestion</sub>
      </td>
    </tr>
    <tr>
      <td align="center" width="50%">
        <img src="docs/assets/voice-assistant.png" alt="VOXORA Voice Assistant & 3D Character" width="100%" />
        <br />
        <sub><strong>Voice Assistant</strong> — Document selector, language controls, and Three.js character</sub>
      </td>
      <td align="center" width="50%">
        <img src="docs/assets/history.png" alt="VOXORA Conversation History" width="100%" />
        <br />
        <sub><strong>Conversation History</strong> — Persisted transcripts, grounded citations, and session logs</sub>
      </td>
    </tr>
  </table>
</div>

---

## Features

| Category | Capability | Status |
|---|---|---|
| **Authentication & Security** | Email OTP registration & password reset, Argon2id hashing, short-lived JWT access cookies + rotating hashed refresh tokens, double-submit CSRF, Helmet CSP, per-user/IP rate limits | **Implemented & Verified** |
| **Document Management** | Signed direct-to-Cloudinary private `raw` uploads (bypassing Vercel's 4.5 MB body cap) + local Multer fallback, magic-byte & DOCX ZIP-bomb checks, SHA-256 deduplication | **Implemented & Verified** |
| **Document Processing** | `worker_threads` extraction (`pdf-parse`, `mammoth`, UTF-8), Unicode NFC normalization, sentence-aware chunking (`1600` chars / `200` overlap, Devanagari `।`) | **Implemented & Verified** |
| **RAG & Embeddings** | Gemini `gemini-embedding-2` (768 dims), MongoDB Atlas `$vectorSearch` (`chunk_vector_index`, cosine) with strict `userId` / `documentId` / `version` pre-filtering & citations | **Implemented & Verified** |
| **Real-Time Voice** | LiveKit WebRTC rooms, Silero VAD, Sarvam STT (`saaras:v3`) & TTS (`bulbul:v3`), Gemini LLM, barge-in interruption, Three.js audio-reactive character | **Implemented & Verified** (live E2E locally) |
| **Multilingual Support** | `auto`, `en-IN`, `hi-IN`, `mr-IN`, Devanagari output enforcement, runtime language switching | **Implemented & Verified** (unit + live EN/HI turns) |
| **History & Observability** | Persisted `ConversationMessage` & `SessionEvent` (`turn_telemetry` per stage), Pino JSON logging with secret redaction | **Implemented & Verified** |
| **Background & Cloud Hosting** | Standalone ingestion worker (`scripts/worker.js`) & LiveKit agent (`agent/index.js`) with Docker + OCI Compose/systemd configs | **Configured Locally** (OCI VM pending provisioning) |

See [docs/features.md](docs/features.md) and [docs/roadmap.md](docs/roadmap.md) for the full feature matrix and remaining P0–P3 work.

---

## Architecture

```mermaid
flowchart LR
  Browser["Browser (EJS · Vanilla JS · Three.js · LiveKit WebRTC)"] -->|HTTPS + HttpOnly JWT/CSRF| Vercel["Vercel Web/API (api/index.js · Express 5)"]
  Browser <-->|WSS Signaling + WebRTC Audio| LiveKit["LiveKit Cloud"]
  Vercel -->|Mongoose + $vectorSearch| Atlas["MongoDB Atlas (voxora)"]
  Vercel -->|Distributed Rate Limits & Cache| Redis["Upstash Redis"]
  Vercel -->|Signed Upload Params & Asset Verify| Cloud["Cloudinary (Private Raw)"]
  Browser -->|Direct Signed Upload| Cloud
  Vercel -->|SMTP TLS 587| Brevo["Brevo SMTP (OTP)"]

  subgraph Persistent["Persistent Processes (Local / Docker — OCI VM Pending)"]
    Worker["Ingestion Worker (scripts/worker.js)"]
    Agent["LiveKit Agent (agent/index.js)"]
  end

  Worker -->|Poll Queued Jobs & Write Chunks| Atlas
  Worker -->|Private Download| Cloud
  Worker -->|768-dim Embeddings| Gemini["Google Gemini API"]
  Worker -->|Invalidate Cache| Redis

  Agent <-->|WebSocket + Audio| LiveKit
  Agent -->|HTTPS + INTERNAL_API_TOKEN| Vercel
  Agent -->|STT saaras:v3 & TTS bulbul:v3| Sarvam["Sarvam AI"]
  Agent -->|Grounded LLM| Gemini
```

Deep-dive diagrams for Auth, Ingestion, RAG, Voice, CI/CD, and Deployment live in [docs/architecture.md](docs/architecture.md).

---

## Technology Stack

| Layer | Technology | Role in VOXORA |
|---|---|---|
| **Frontend** | EJS (`7.0.2`), HTML5, CSS3, Vanilla JS | Server-rendered views and lightweight client controllers without a bundler |
| **3D & Motion** | Three.js (`0.170.0`), GSAP (`3.12.7`), Lenis (`1.3.11`) | Audio-reactive 3D voice character, reveal animations, and smooth scrolling |
| **Backend** | Node.js `>=22.0.0`, Express (`5.3.0`, CommonJS), Zod (`4.6.7`) | HTTP APIs, SSR pages, schema validation, and internal agent endpoints |
| **Database & Search** | MongoDB Atlas, Mongoose (`9.14.2`), Atlas Vector Search | Primary persistence (`voxora`) and `$vectorSearch` cosine retrieval (`768` dims) |
| **Cache & Rate Limit** | Upstash Redis (`@upstash/redis`) | Distributed sliding-window rate limiters and user-scoped analytics/RAG cache |
| **Storage & Email** | Cloudinary (`cloudinary`), Multer (`2.5.0`), Nodemailer (`11.2.0`) | Private `raw` document storage (direct signed uploads) and Brevo SMTP OTP emails |
| **AI & Voice** | `@google/genai`, `@livekit/agents`, `livekit-server-sdk`, `livekit-client`, Sarvam AI, Silero VAD | `gemini-embedding-2`, Gemini LLM, WebRTC rooms, `saaras:v3` STT, `bulbul:v3` TTS |
| **Security** | `argon2`, `jsonwebtoken`, `helmet`, `csrf-sync` / double-submit CSRF, `pino` | Argon2id password hashing, JWT + rotating refresh tokens, CSP, redacted logs |
| **Infra & QA** | Docker (`node:22-bookworm-slim`), Vercel, GitHub Actions, GHCR, Playwright, `node:test`, ESLint | Serverless web deploy, ARM64 container builds, automated CI/CD, unit/API/E2E suites |

---

## Quick Start

1. **Clone & install**
   ```bash
   git clone https://github.com/IshanWankhede/VOXORA.git
   cd VOXORA
   npm ci
   ```
2. **Configure environment**
   ```bash
   cp .env.example .env
   ```
   Set `MONGODB_URI`, `JWT_ACCESS_SECRET`, `INTERNAL_API_TOKEN`, and provider keys (or keep `mock` / `local` / `memory` defaults for offline development). See [docs/environment-variables.md](docs/environment-variables.md).
3. **Initialize database & admin (first run against Atlas)**
   ```bash
   npm run db:indexes
   npm run db:vector-index
   npm run create-admin
   ```
4. **Run the three processes (in separate terminals)**
   ```bash
   npm run dev:web       # Express web + API server (:3000)
   npm run start:worker  # Document ingestion & session cleanup worker
   npm run dev:agent     # LiveKit voice agent worker
   ```
5. **Run quality checks**
   ```bash
   npm run lint
   npm test
   npm run test:e2e
   npm audit --omit=dev
   ```

---

## Documentation

| Guide | Description |
|---|---|
| [Documentation Hub](docs/README.md) | Complete index of all technical documents |
| [Architecture](docs/architecture.md) | All 7 Mermaid diagrams (System, Auth, Ingestion, RAG, Voice, CI/CD, Deployment) |
| [Features](docs/features.md) | Implemented vs. pending capability breakdown |
| [Authentication](docs/authentication.md) | OTP registration, Argon2id, JWT + refresh-token rotation, CSRF |
| [Document Ingestion](docs/document-ingestion.md) | Signed Cloudinary uploads, extraction, chunking, worker leases |
| [RAG Pipeline](docs/rag-pipeline.md) | Gemini embeddings, Atlas `$vectorSearch`, citations, grounding rules |
| [Voice Architecture](docs/voice-architecture.md) | LiveKit WebRTC, Sarvam STT/TTS, Silero VAD, barge-in, Three.js, telemetry |
| [Database Schema](docs/database-schema.md) | All 9 Mongoose models, indexes, TTLs, and Mermaid ER diagram |
| [API Reference](docs/api-reference.md) | Every public, admin, internal, webhook, and health endpoint |
| [Deployment](docs/deployment.md) | Vercel production status, OCI Always Free setup, local worker caveats |
| [CI/CD](docs/ci-cd.md) | GitHub Actions workflows, ARM64 GHCR builds, secrets, rollback |
| [Environment Variables](docs/environment-variables.md) | Full `.env.example` matrix separated by process |
| [Testing](docs/testing.md) | Unit, API, security, integration, Playwright E2E, and live WebRTC tests |
| [Security](docs/security.md) | Threat controls, upload validation, CSP, Pino redaction |
| [Troubleshooting](docs/troubleshooting.md) | Common upload, worker, vector search, and voice issues |
| [Roadmap](docs/roadmap.md) | Completed milestones and prioritized P0–P3 remaining work |
| [Contributing](docs/contributing.md) | Local workflow, Docker commands, PR and security expectations |
