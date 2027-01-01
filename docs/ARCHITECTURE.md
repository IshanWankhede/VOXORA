# VOXORA Architecture

VOXORA is a two-process Node.js application that separates HTTP/data orchestration from real-time WebRTC media processing.

## 1. High-Level System Architecture

```mermaid
flowchart TB
    subgraph Client["User Browser (EJS + Vanilla JS)"]
        UI["Dashboard / Documents / History / Settings"]
        VoiceUI["Voice UI + Three.js 3D Character + livekit-client"]
        AuthClient["auth-client.js (401 Single-Flight Refresh)"]
    end

    subgraph Web["Express Web Server (src/app.js · api/index.js)"]
        AuthMW["JWT & CSRF Middleware"]
        API["REST API (/api/v1/*) & Pages"]
        Internal["Internal Agent API (/internal/v1/*)"]
        Webhooks["LiveKit Webhooks (/webhooks/livekit)"]
        Ingest["Ingestion Worker (src/jobs/ingestionWorker.js)"]
    end

    subgraph Data["Managed Data & Storage"]
        Atlas[("MongoDB Atlas (voxora)")]
        Redis[("Upstash Redis")]
        Cloud["Cloudinary (Private Raw Assets)"]
    end

    subgraph Voice["Real-Time Voice"]
        LK["LiveKit Server"]
        Agent["LiveKit Agent Worker (agent/index.js)"]
    end

    subgraph AI["AI Providers"]
        Gemini["Google Gemini (Embeddings & LLM)"]
        Sarvam["Sarvam AI (STT & TTS)"]
    end

    UI --> AuthClient --> AuthMW --> API
    VoiceUI <-->|WSS + WebRTC Audio| LK
    Agent <-->|WebSocket + WebRTC Audio| LK
    Agent -->|Bearer INTERNAL_API_TOKEN| Internal
    LK -->|Signed Webhook| Webhooks
    API --> Atlas
    API --> Redis
    API --> Cloud
    Ingest --> Atlas
    Ingest --> Cloud
    Ingest --> Gemini
    API -->|Query Embedding + $vectorSearch| Gemini
    API -->|Room & Token API| LK
    Agent --> Gemini
    Agent --> Sarvam
```

---

## 2. Frontend / Backend Communication

- **Server-Rendered Pages (EJS):** Express renders HTML views (`src/views/pages/*`) protected by `requireAuthPage` or `requireGuestPage`. CSRF tokens are injected into `<meta name="csrf-token">` and hidden form `_csrf` inputs.
- **API Requests:** Browser scripts use `fetch()` with `credentials: 'same-origin'` and `X-CSRF-Token`.
- **Automatic Token Refresh:** `public/js/core/auth-client.js` wraps `window.fetch` for `/api/v1/*` endpoints. On a `401` response, it issues a single-flight `POST /api/v1/auth/refresh`, updates the CSRF meta/inputs, and retries the original request once.

---

## 3. Authentication & JWT Lifecycle

VOXORA uses stateless `HttpOnly` JWT access cookies paired with rotating, hashed refresh tokens stored in MongoDB Atlas:

1. **Login / Register:** `POST /api/v1/auth/login` or `POST /api/v1/auth/register` issues:
   - `voxora.at`: Short-lived `HS256` JWT (`JWT_ACCESS_TTL_SECONDS`, default `900s`).
   - `voxora.rt`: 48-byte random opaque refresh token (`JWT_REFRESH_TTL_SECONDS`, default `604800s` / 7 days; `30d` with `rememberMe`), stored only as a SHA-256 hash in `refreshtokens`.
   - `voxora.csrf`: Rotated `HttpOnly` double-submit CSRF cookie.
2. **Page Refresh Restoration:** If `voxora.at` is missing or expired when loading a protected page, `requireAuthPage` automatically rotates `voxora.rt` server-side and sets fresh cookies before rendering.
3. **Refresh Rotation & Reuse Detection:** `POST /api/v1/auth/refresh` atomically revokes the presented token, creates a replacement in the same `familyId`, and revokes the entire `familyId` if an already-rotated token is replayed outside the `2000ms` concurrent-request grace window.

See [AUTHENTICATION.md](AUTHENTICATION.md) for the complete authentication specification.

---

## 4. Document Ingestion & RAG Pipeline

1. **Upload (`POST /api/v1/documents`):** Multer writes the upload to a temporary file; `validateUploadedFile` checks extension, magic bytes, PDF structure, and DOCX ZIP-bomb limits; `documentService` computes SHA-256, stores the file in Cloudinary (`private` `raw` asset) or local disk, creates a `Document` (`status: 'queued'`), and invalidates the user's analytics cache in Redis.
2. **Background Ingestion (`src/jobs/ingestionWorker.js`):** Claims queued jobs with a 5-minute lease, extracts text in a `worker_threads` worker (`src/services/extraction/worker.js`), normalizes Unicode (NFC), chunks text (`1600` target chars, `200` overlap), embeds chunks via `gemini-embedding-2` (`768` dims), writes versioned `DocumentChunk` records, and atomically switches `activeVersion` and `status: 'ready'`.
3. **Retrieval (`src/services/retrievalService.js`):** Checks Redis retrieval cache, embeds the query (`task: question answering | query: ...`), executes `$vectorSearch` on MongoDB Atlas `chunk_vector_index` pre-filtered by `userId` and `[{ documentId, version: activeVersion }]`, applies `RETRIEVAL_MIN_SCORE` (`0.65`) and `CONTEXT_CHAR_CAP` (`6000`), and returns `S1..Sn` citations.

See [RAG.md](RAG.md) for full details.

---

## 5. Upstash Redis Usage

- **Distributed Rate Limiting:** Atomic Lua `INCR` + `PEXPIRE`/`PTTL` store in `src/middleware/rateLimit.js` protecting login, OTP send/verify, password reset, uploads, AI search, and voice session creation.
- **User-Isolated Caching:** `src/services/cacheService.js` caches dashboard analytics (`60s` TTL) and version-scoped retrieval results (`120s` TTL) with explicit invalidation on document/session mutations and fail-open error handling.

---

## 6. LiveKit Voice Session Flow

```mermaid
sequenceDiagram
    participant B as Browser
    participant W as Express Web Server
    participant L as LiveKit Server
    participant A as Agent Worker

    B->>W: POST /api/v1/sessions { documentIds, language }
    W->>W: Verify ownership & ready status, create VoiceSession (pending)
    W->>L: Mint room grant + RoomAgentDispatch ({ sessionId })
    W-->>B: { sessionId, livekitUrl, token }
    B->>L: Connect WebRTC room
    L->>A: Dispatch job with metadata { sessionId }
    A->>W: GET /internal/v1/sessions/:sessionId
    A->>W: POST /internal/v1/sessions/:sessionId/agent-joined
    A->>W: POST /internal/v1/sessions/:sessionId/activate
    B->>L: User speaks
    A->>W: POST /internal/v1/sessions/:sessionId/search { query }
    W-->>A: Grounded chunks + citations (S1..Sn)
    A->>L: Stream TTS audio + lk.transcription
    A->>W: POST /internal/v1/sessions/:sessionId/messages
    B->>W: POST /api/v1/sessions/:sessionId/end
    W->>L: Delete room
```

---

## 7. Security Boundaries & Error Handling

- **Ownership:** Every MongoDB query for documents, chunks, sessions, and transcripts filters by `userId`.
- **Agent Isolation:** The LiveKit agent never receives `userId` or `documentIds` in room metadata—only `sessionId`. Scope is resolved server-side in `voiceSessionService.js`.
- **Error Envelope:** All API errors pass through `src/middleware/errorHandler.js` and return `{ error: { code, message, details }, meta: { requestId } }` without stack traces or secret leakage.
