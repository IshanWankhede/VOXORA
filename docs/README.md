# VOXORA Documentation Index

Complete technical documentation for **VOXORA** — a browser-based, document-grounded, multilingual AI voice assistant.

## Architecture & Product

| Document | Description |
|---|---|
| [ARCHITECTURE](ARCHITECTURE.md) | System architecture, JWT/RAG/Redis/Cloudinary/LiveKit flows, and sequence diagrams |
| [PRD](PRD.md) | Product requirements, target user, functional scope, and success criteria |
| [DECISIONS](DECISIONS.md) | Architecture Decision Records (including ADR-012: Browser WebRTC) |
| [READINESS](READINESS.md) | Implementation status across Phases 01–20 |

## Backend, Auth & Data

| Document | Description |
|---|---|
| [AUTHENTICATION](AUTHENTICATION.md) | JWT access/refresh tokens, rotation, reuse detection, OTP flows, roles, and CSRF |
| [DATABASE](DATABASE.md) | MongoDB Atlas schemas, collections, indexes, and Redis vs MongoDB responsibilities |
| [API](API.md) | REST, Internal Agent, Health, and LiveKit Webhook HTTP contracts |
| [SECURITY](SECURITY.md) | Security controls, rate limits, isolation boundaries, and secret rotation |
| [ERROR_HANDLING](ERROR_HANDLING.md) | Error taxonomy, timeouts, retries, and graceful degradation |

## RAG & Infrastructure

| Document | Description |
|---|---|
| [RAG](RAG.md) | Extraction, chunking, Gemini embeddings, Atlas `$vectorSearch`, and citations |
| [DOCUMENT_PROCESSING](DOCUMENT_PROCESSING.md) | Detailed extraction, normalization, and worker-thread pipeline |
| [RAG_PIPELINE](RAG_PIPELINE.md) | Retrieval evaluation and prompt grounding |
| [INFRASTRUCTURE](INFRASTRUCTURE.md) | MongoDB Atlas, Upstash Redis, Cloudinary, and LiveKit integration |

## Voice, Agent & Frontend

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
| [ENVIRONMENT](ENVIRONMENT.md) | Complete environment variable reference and validation rules |
| [DEPLOYMENT](DEPLOYMENT.md) | Vercel, LiveKit worker, MongoDB Atlas, Upstash Redis, and Cloudinary deployment |
| [TESTING](TESTING.md) | Unit, API, integration, security, RAG evaluation, and E2E test strategy |
| [TROUBLESHOOTING](TROUBLESHOOTING.md) | Common setup, LiveKit, MongoDB, and audio issues and resolutions |
| [Operations Runbook](runbooks/operations.md) | Linux host setup, systemd, Caddy, backups, and secret rotation |
| [LiveKit Setup Runbook](runbooks/livekit-setup.md) | Local `livekit-server --dev` and agent worker dispatch setup |
