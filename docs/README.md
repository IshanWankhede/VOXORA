# VOXORA Documentation Index

Complete technical documentation for **VOXORA** — a browser-based, document-grounded, multilingual AI voice assistant.

## Architecture & Product

| Document | Description |
|---|---|
| [PRD](PRD.md) | Product requirements, target user, functional scope, and success criteria |
| [ARCHITECTURE](ARCHITECTURE.md) | Two-service system architecture, component boundaries, and sequence diagrams |
| [DECISIONS](DECISIONS.md) | Architecture Decision Records (including ADR-012: Browser WebRTC) and verification status |
| [READINESS](READINESS.md) | Implementation status across Phases 01–20 and remaining production checks |

## Backend, Data & APIs

| Document | Description |
|---|---|
| [DATABASE](DATABASE.md) | MongoDB / Mongoose schemas, indexes, relationships, and TTL retention |
| [API](API.md) | Public, Admin, Internal Agent, and LiveKit Webhook HTTP contracts |
| [AUTHENTICATION](AUTHENTICATION.md) | Session cookies, `argon2` hashing, CSRF protection, and LiveKit token minting |
| [SECURITY](SECURITY.md) | Security controls, CSP/headers, rate limits, prompt injection defense, and threat model |
| [ERROR_HANDLING](ERROR_HANDLING.md) | Error taxonomy, timeouts, retries, and graceful degradation |

## Document Intelligence & RAG

| Document | Description |
|---|---|
| [DOCUMENT_PROCESSING](DOCUMENT_PROCESSING.md) | File validation, worker-thread extraction (PDF/DOCX/TXT), normalization, chunking, and embeddings |
| [RAG_PIPELINE](RAG_PIPELINE.md) | Atlas Vector Search, in-memory fallback, grounded prompt construction, and evaluation |

## Voice, Agent & 3D Frontend

| Document | Description |
|---|---|
| [CALL_FLOW](CALL_FLOW.md) | End-to-end voice session lifecycle, state transitions, reconnection, and cleanup |
| [LIVEKIT](LIVEKIT.md) | LiveKit rooms, explicit agent dispatch, browser `livekit-client`, and connectivity |
| [AI_AGENT](AI_AGENT.md) | LiveKit agent worker behavior, tools (`search_documents`, `end_session`), and turn handling |
| [MULTILINGUAL_VOICE](MULTILINGUAL_VOICE.md) | Sarvam STT/TTS, English/Hindi/Marathi/Hinglish detection, and code-mixing policy |
| [UI_UX_DESIGN](UI_UX_DESIGN.md) | Monochrome design system, typography, dock, Lenis/GSAP animations, and screens |
| [CHARACTER_SYSTEM](CHARACTER_SYSTEM.md) | Three.js 3D Scarf Character, depth-map shader, audio reactivity, and state machine |

## Operations & Testing

| Document | Description |
|---|---|
| [ENVIRONMENT](ENVIRONMENT.md) | Environment variables, validation rules, and provider selection |
| [TESTING](TESTING.md) | Unit, API, integration, security, RAG evaluation, and E2E test strategy |
| [DEPLOYMENT](DEPLOYMENT.md) | Local development and production deployment overview |
| [TROUBLESHOOTING](TROUBLESHOOTING.md) | Common setup, LiveKit, MongoDB, and audio issues and resolutions |
| [Operations Runbook](runbooks/operations.md) | Production Linux host setup, systemd, Caddy, backups, and secret rotation |
| [LiveKit Setup Runbook](runbooks/livekit-setup.md) | Local `livekit-server --dev` and agent worker dispatch setup |

## Archive

- [PLIVO_TELEPHONY](archive/PLIVO_TELEPHONY.md) — Superseded outbound PSTN/SIP research (kept for historical context; see ADR-012).
