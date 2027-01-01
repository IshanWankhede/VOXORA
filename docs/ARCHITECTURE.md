# VOXORA Architecture

VOXORA is structured as **three decoupled Node.js 22 (CommonJS) processes** backed by managed cloud services:

1. **Web & API Server** ([api/index.js](file:///d:/Codes/Projects/VOXORA/api/index.js) on Vercel / [src/server.js](file:///d:/Codes/Projects/VOXORA/src/server.js) locally & in Docker) — Renders EJS views, serves static assets, handles JWT authentication, issues signed upload/download URLs, mints LiveKit room tokens, serves RAG search for the agent, and persists transcripts/telemetry.
2. **Background Ingestion & Cleanup Worker** ([scripts/worker.js](file:///d:/Codes/Projects/VOXORA/scripts/worker.js)) — Polls MongoDB Atlas for `queued` documents, downloads private assets from Cloudinary, extracts/normalizes/chunks text, generates Gemini embeddings, writes `DocumentChunk` records, and expires stale voice sessions.
3. **LiveKit Voice Agent** ([agent/index.js](file:///d:/Codes/Projects/VOXORA/agent/index.js) + [agent/agent.js](file:///d:/Codes/Projects/VOXORA/agent/agent.js)) — Connects to LiveKit Cloud rooms, runs Silero VAD + Sarvam STT/TTS + Gemini LLM, calls `search_documents` over `/internal/v1/sessions/:sessionId/search`, and streams transcripts/telemetry back to the web API.

---

## Diagram 1: High-Level System Architecture

```mermaid
flowchart TB
  Browser["Browser Client (EJS · Vanilla JS · Three.js · livekit-client)"]
  Vercel["Web & API Server — DEPLOYED on Vercel Hobby (api/index.js)"]
  Atlas["MongoDB Atlas (voxora) + Vector Search"]
  Redis["Upstash Redis (Rate Limits & Cache)"]
  Cloud["Cloudinary (Private Raw Document Storage)"]
  Brevo["Brevo SMTP (OTP Emails)"]
  LiveKit["LiveKit Cloud (Signaling & WebRTC)"]
  Gemini["Google Gemini API (Embeddings & LLM)"]
  Sarvam["Sarvam AI (saaras:v3 STT & bulbul:v3 TTS)"]

  subgraph NotYetHosted["Persistent Processes (Verified Locally / Docker — Cloud VM Pending)"]
    Worker["Ingestion Worker (scripts/worker.js)"]
    Agent["LiveKit Voice Agent (agent/index.js)"]
  end

  Browser -->|HTTPS + JWT/CSRF Cookies| Vercel
  Browser -->|Direct Signed Upload| Cloud
  Browser <-->|WSS + WebRTC Audio| LiveKit

  Vercel -->|Mongoose + $vectorSearch| Atlas
  Vercel -->|REST Rate Limit & Cache| Redis
  Vercel -->|Signed Params & Verify| Cloud
  Vercel -->|TLS 587| Brevo
  Vercel -->|Room & Token API| LiveKit

  Worker -->|Claim Jobs & Write Chunks| Atlas
  Worker -->|Private Fetch| Cloud
  Worker -->|gemini-embedding-2| Gemini
  Worker -->|Invalidate Analytics| Redis

  Agent <-->|WebSocket + Audio| LiveKit
  Agent -->|HTTPS + INTERNAL_API_TOKEN| Vercel
  Agent -->|LLM| Gemini
  Agent -->|STT & TTS| Sarvam
```

---

## Diagram 2: Authentication Flow

```mermaid
sequenceDiagram
  autonumber
  actor U as Browser
  participant A as Auth API (/api/v1/auth)
  participant M as MongoDB Atlas (users, emailotps, refreshtokens)
  participant R as Upstash Redis
  participant E as Brevo SMTP

  U->>A: GET /api/v1/auth/csrf
  A-->>U: Set voxora.csrf cookie + return csrfToken

  U->>A: POST /api/v1/auth/otp/request (email + X-CSRF-Token)
  A->>R: Check email action rate limit
  A->>M: Upsert EmailOtp (6-digit SHA-256 hash, 10m TTL)
  A->>E: Send 6-digit OTP email
  A-->>U: 200 OK (generic response, prevents enumeration)

  U->>A: POST /api/v1/auth/otp/verify (email, otp)
  A->>M: Verify hashed OTP (max 5 attempts)
  U->>A: POST /api/v1/auth/register (name, email, password, acceptTerms)
  A->>M: Argon2id hash -> create User (role: "user") + set voxora.at & voxora.rt cookies

  U->>A: POST /api/v1/auth/login (email, password)
  A->>R: Check login rate limit
  A->>M: Verify Argon2id passwordHash (lock after 5 failures)
  A->>M: Store SHA-256 RefreshToken (familyId, expiresAt)
  A-->>U: Set HttpOnly voxora.at (15m) + voxora.rt (7d) + voxora.csrf

  U->>A: POST /api/v1/auth/refresh (on 401 ACCESS_TOKEN_EXPIRED)
  A->>M: Rotate RefreshToken (detect reuse -> revoke family if reused)
  A-->>U: Issue fresh voxora.at + rotated voxora.rt + csrfToken

  U->>A: POST /api/v1/auth/password-reset/otp/request -> verify -> complete
  A->>M: Update Argon2id passwordHash & revoke all active RefreshTokens
```

---

## Diagram 3: Document Ingestion Pipeline

```mermaid
flowchart LR
  Upload["POST /upload-signature -> Browser Direct POST -> Cloudinary Private Raw"] --> Complete["POST /complete-upload"]
  LocalUpload["Local Dev Fallback: POST /api/v1/documents (Multer)"] --> Validate
  Complete --> VerifyCloud["Verify Asset via Cloudinary API + Temp Download"]
  VerifyCloud --> Validate["Magic-Byte / DOCX ZIP-Bomb Check + SHA-256"]
  Validate --> CreateDoc["Create Document (status: queued, attempts: 0)"]
  CreateDoc --> Poll["Worker Polls MongoDB Every 2s (scripts/worker.js)"]
  Poll --> Claim["Atomic Claim: status=processing, leaseUntil=+5m, attempts+1"]
  Claim --> Extract["Extract Text in worker_threads (pdf-parse / mammoth / UTF-8)"]
  Extract --> Normalize["Unicode NFC + Page Header/Footer Cleanup"]
  Normalize --> Chunk["Sentence-Aware Chunking (1600 target / 200 overlap)"]
  Chunk --> Embed["Gemini Embeddings (gemini-embedding-2, 768 dims)"]
  Embed --> Store["Insert DocumentChunks + Activate version -> status: ready"]
  Store --> Cache["Invalidate User Redis Analytics Cache"]

  Claim -.->|Error with attempts < 3| Requeue["Lease Expires / Retry up to 3 Attempts"]
  Claim -.->|attempts >= 3 or Fatal Error| Failed["status: failed (error.code recorded)"]
```

---

## Diagram 4: RAG Retrieval Pipeline

```mermaid
flowchart LR
  Q["User Spoken Question"] --> STT["Sarvam STT (saaras:v3)"]
  STT --> Tool["Gemini LLM Calls search_documents(query, topK)"]
  Tool --> Internal["POST /internal/v1/sessions/:sessionId/search (Bearer INTERNAL_API_TOKEN)"]
  Internal --> Scope["Load VoiceSession -> Enforce userId + selectedDocumentIds + status=active/pending"]
  Scope --> QEmbed["Embed Query (gemini-embedding-2, 768 dims)"]
  QEmbed --> Vector["Atlas $vectorSearch (chunk_vector_index, cosine) with pre-filter: userId, documentId, version"]
  Vector --> Threshold["Filter by RETRIEVAL_MIN_SCORE (0.65)"]
  Threshold --> Context["Wrap Chunks in untrusted_document_context XML (S1..Sn, documentName, page)"]
  Context --> LLM["Gemini LLM Grounded Answer"]
  LLM --> TTS["Sarvam TTS (bulbul:v3) -> LiveKit Audio -> Browser Playback"]
```

---

## Diagram 5: Real-Time Voice Architecture

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser (livekit-client + Three.js)
  participant W as Express API (/api/v1/sessions)
  participant LK as LiveKit Cloud
  participant AG as LiveKit Agent (agent/agent.js)
  participant S as Sarvam STT/TTS + Gemini LLM

  B->>W: POST /api/v1/sessions (documentIds[1..5], language)
  W->>LK: Create Room + Dispatch VOXORA-agent ({ sessionId })
  B->>W: POST /api/v1/sessions/:sessionId/token
  W-->>B: Short-lived LiveKit JWT (600s)
  B->>LK: WebRTC Connect (Mic Audio)
  AG->>W: GET /internal/v1/sessions/:sessionId & POST /agent-joined (parallel with room connect)
  AG->>LK: Connect (AUDIO_ONLY) + Activate Session

  B->>LK: Spoken Audio
  LK->>AG: Audio Frames -> Silero VAD
  AG->>S: Sarvam STT (saaras:v3) -> Final Transcript
  AG->>W: POST /internal/v1/sessions/:sessionId/search
  AG->>S: Gemini LLM + Sarvam TTS (bulbul:v3)
  AG->>LK: Stream AI Audio + lk.transcription + voxora:voice_state
  LK->>B: Audio Playback + Three.js Lip/Amplitude Animation

  Note over B,AG: Barge-in: Silero VAD + STT minWords(1) triggers session.interrupt() & stops playback
  AG->>W: POST /messages & POST /events (turn_telemetry)
```

---

## Diagram 6: CI/CD Pipeline

```mermaid
flowchart LR
  Push["Push or PR to main"] --> CI[".github/workflows/ci.yml (ubuntu-latest, Node 22)"]
  CI --> Lint["npm run lint"]
  Lint --> Test["npm test (92 unit/API/integration/security tests)"]
  Test --> E2E["npm run test:e2e (6 Playwright specs)"]
  E2E --> Audit["npm audit --omit=dev"]

  Audit -->|Only on push to main & CI success| Deploy[".github/workflows/deploy.yml (production-deploy)"]
  Deploy --> ARM["build-and-push-arm64 (ubuntu-24.04-arm)"]
  ARM --> GHCR["Push ghcr.io/ishanwankhede/voxora:sha-<12> & :arm64-latest"]
  GHCR --> VercelDeploy["deploy-vercel: vercel pull -> build --prod -> deploy --prebuilt --prod"]

  GHCR -.->|Configured but NOT provisioned yet| OCI["OCI ARM64 VM (systemd timer + voxora-update.sh)"]
```

See [docs/ci-cd.md](ci-cd.md) for triggers, concurrency, GitHub Secrets, and OCI rollback mechanics.

---

## Diagram 7: Current Deployment Architecture

```mermaid
flowchart TB
  Users["End Users (Browser)"] -->|HTTPS| LiveWeb["Vercel Hobby — LIVE (https://voxora-kohl.vercel.app)"]
  LiveWeb --> Atlas["MongoDB Atlas M0 — LIVE"]
  LiveWeb --> Upstash["Upstash Redis — LIVE"]
  LiveWeb --> Cloudinary["Cloudinary — LIVE"]
  LiveWeb --> Brevo["Brevo SMTP — LIVE"]
  LiveWeb --> LK["LiveKit Cloud — LIVE"]

  subgraph PendingCloud["Not Yet Provisioned on Cloud (Run Locally Today)"]
    Worker["Ingestion Worker (scripts/worker.js)"]
    Agent["LiveKit Voice Agent (agent/index.js)"]
  end

  Worker -.->|Local Process| Atlas
  Worker -.->|Local Process| Cloudinary
  Agent -.->|Local Process| LK
  Agent -.->|Local Process| LiveWeb
```
