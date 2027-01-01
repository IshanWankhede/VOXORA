# VOXORA Documentation Hub

Welcome to the technical documentation for **VOXORA** — a browser-based, document-grounded, multilingual AI voice assistant.

## Reading Order for Engineers

1. [Architecture Overview & Diagrams](architecture.md) — Understand the 3-process architecture and all 7 system diagrams.
2. [Features Matrix](features.md) — What is implemented and verified vs. configured or pending.
3. [Contributing & Developer Setup](contributing.md) — Run VOXORA locally or with Docker Compose in under 5 minutes.
4. [Environment Variables](environment-variables.md) — Complete configuration matrix across Web, Worker, and LiveKit Agent.

## Core Subsystems

| Document | Coverage |
|---|---|
| [Authentication](authentication.md) | OTP registration/reset, Argon2id, JWT + rotating refresh tokens, CSRF |
| [Document Ingestion](document-ingestion.md) | Signed direct Cloudinary uploads, extraction, normalization, chunking, worker leases |
| [RAG Pipeline](rag-pipeline.md) | Gemini embeddings, Atlas `$vectorSearch`, user/document isolation, citations |
| [Voice Architecture](voice-architecture.md) | LiveKit WebRTC, Sarvam STT/TTS, Gemini LLM, Silero VAD, Three.js, telemetry |
| [Database Schema](database-schema.md) | All 9 Mongoose models, indexes, TTLs, and ER diagram |
| [API Reference](api-reference.md) | Every Express route, auth requirement, payload, and error code |

## Operations, Quality & Planning

| Document | Coverage |
|---|---|
| [Deployment Guide](deployment.md) | Current Vercel status, OCI Always Free ARM64 topology, worker hosting caveats |
| [CI/CD Pipeline](ci-cd.md) | GitHub Actions (`ci.yml`, `deploy.yml`), GHCR ARM64 builds, secrets, rollback |
| [Testing Guide](testing.md) | `node:test`, Playwright E2E, live WebRTC E2E, mock vs. live boundaries |
| [Security Architecture](security.md) | CSP, rate limiting, file-signature/ZIP-bomb checks, internal service auth, redaction |
| [Troubleshooting](troubleshooting.md) | Diagnosing queued documents, CSP upload errors, voice stalls, and Atlas indexes |
| [Roadmap](roadmap.md) | Honest status of every subsystem and prioritized P0–P3 remaining work |
