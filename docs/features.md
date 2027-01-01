# VOXORA Features

Every capability below is classified strictly by what is verified in the codebase today.

## 1. Authentication & Security — Implemented & Verified
- Unified `users` collection (`user` and `admin` roles) with CLI-only admin bootstrap (`npm run create-admin`).
- 6-digit email OTP registration verification and password-reset OTP flow via Brevo/SMTP (`EmailOtp` model with 10-minute OTP TTL and 5-attempt lockout).
- Argon2id password hashing (`argon2`), account lockout after 5 failed logins (`15` minutes).
- Stateless JWT access cookies (`voxora.at`, 15 min default) + SHA-256 hashed rotating refresh tokens (`voxora.rt`, 7 days default) with family reuse-detection revocation (`RefreshToken` model).
- Double-submit CSRF protection (`voxora.csrf` + `X-CSRF-Token`), Helmet CSP, `Permissions-Policy: microphone=(self)`, and Upstash Redis / in-memory rate limiting.

## 2. Document Management — Implemented & Verified
- Supports **PDF**, **DOCX**, and **TXT** uploads.
- Production **signed direct-to-Cloudinary** upload flow (`POST /api/v1/documents/upload-signature` → direct browser `POST` → `POST /api/v1/documents/complete-upload`) bypassing Vercel's 4.5 MB body cap, plus Multer `POST /api/v1/documents` for local development/tests.
- Server-side magic-byte validation, DOCX ZIP-bomb/nested-path/macro inspection (`yauzl`), SHA-256 per-user deduplication, chunk inspection, reprocessing, signed private downloads, and cascade deletion.

## 3. Intelligent Document Processing — Implemented & Verified
- Isolated `worker_threads` text extraction (`pdf-parse`, `mammoth`, UTF-8) with configurable page and character caps.
- Unicode NFC normalization, hyphenated line-break rejoining, and repeated page header/footer stripping.
- Sentence- and heading-aware chunking (`1600` target chars, `200` overlap, `4000` hard max, Devanagari `।` boundary support).

## 4. Retrieval-Augmented Generation (RAG) — Implemented & Verified
- **Gemini `gemini-embedding-2`** (`768` dimensions) with retry/backoff on `429`.
- **MongoDB Atlas Vector Search** (`$vectorSearch` on `chunk_vector_index`, `cosine` similarity) pre-filtered by `userId`, `documentId`, and `activeVersion`, plus an exact in-memory cosine adapter (`VECTOR_STORE=memory`) for offline tests.
- Strict grounding prompt wrapping chunks inside `<untrusted_document_context>` with `S1..Sn` source labels, document names, chunk indexes, and page numbers.

## 5. Real-Time Voice Conversations — Implemented & Verified (Local Live WebRTC)
- LiveKit Cloud room creation, server-side participant token minting (`TOKEN_TTL_SECONDS=600`), and explicit `VOXORA-agent` dispatch.
- Silero VAD + Sarvam STT (`saaras:v3`) + Gemini LLM + Sarvam TTS (`bulbul:v3` WebSocket streaming).
- Barge-in interruption (`minDuration: 600`, `minWords: 1`, `falseInterruptionTimeout: 1500` with resumption).
- Dynamic Voice Assistant document selector (`GET /api/v1/documents?status=ready&limit=100` on load and `pageshow`, `Cache-Control: no-store` on `/voice`).
- Interactive Three.js 3D audio-reactive character (`public/js/three/`).

## 6. Multilingual Support — Implemented & Verified
- Supports `auto`, `en-IN`, `hi-IN`, and `mr-IN` with Devanagari script instructions for Hindi/Marathi and runtime language switching.
- Unit-tested across 90+ labeled utterances and verified in live English and Hindi WebRTC turns (Marathi live WebRTC turn remains unverified in live audio E2E).

## 7. Conversation History & Observability — Implemented & Verified
- Persists `VoiceSession`, `ConversationMessage` (with `grounded` flag and `sources` citations), and `SessionEvent` (`turn_telemetry` per stage: `speech_end`, `stt_final`, `eou`, `rag_search`, `llm`, `tts`, `first_audio_speaking`, `barge_in`, `turn_complete`).
- Pino JSON logger with automatic redaction of tokens, cookies, passwords, and secrets.

## 8. Background Processing & Cloud Hosting — Configured Locally / Pending Cloud VM
- Standalone worker ([scripts/worker.js](file:///d:/Codes/Projects/VOXORA/scripts/worker.js)) and LiveKit agent ([agent/index.js](file:///d:/Codes/Projects/VOXORA/agent/index.js)) work locally and in Docker (`linux/arm64` verified).
- **Pending:** Provisioning a persistent cloud host (OCI Always Free ARM64 VM was not provisioned because credit-card verification was unavailable).

## 9. Planned / Incomplete
- Always-on cloud hosting for `worker` and `agent` (see [Roadmap](roadmap.md)).
- External uptime alerting, automated Atlas backup verification, and multi-user concurrency load testing.
