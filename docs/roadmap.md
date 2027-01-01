# Roadmap

## Subsystem Status

| Area | Status | Evidence |
|---|---|---|
| Authentication, Email OTP & JWT Rotation | **Completed** | Verified in `tests/api/auth.test.js` & `tests/e2e/auth.spec.js` |
| Signed Direct Cloudinary Uploads & Validation | **Completed** | Verified in `tests/api/directUpload.test.js` & live Vercel |
| Extraction, Chunking & Gemini Embeddings | **Completed** | Verified in `tests/unit/` & `tests/integration/` |
| Atlas Vector Search & Grounded RAG | **Completed** | Verified live against `voxora.documentchunks` (`chunk_vector_index`) |
| LiveKit WebRTC, Sarvam STT/TTS, Barge-In & Telemetry | **Completed (Local Live)** | Verified in 5 live WebRTC runs (`RUN_LIVE_VOICE_E2E=true`) |
| Multilingual EN/HI/MR Policy | **Completed (EN/HI Live; MR Unit)** | Unit-tested across 90+ utterances; EN/HI verified live |
| Docker (`linux/arm64`) & GitHub Actions CI/CD | **Completed** | Verified `linux/arm64` build + `ci.yml` + `deploy.yml` |
| Vercel Web/API Production Deployment | **Completed** | Live at `https://voxora-kohl.vercel.app` |
| Persistent Cloud Worker Hosting | **Blocked** | OCI VM not provisioned (card verification unavailable) |
| Persistent Cloud Agent Hosting | **Blocked** | OCI VM not provisioned (card verification unavailable) |

## What Still Needs to Be Done

### P0 — Critical Blockers
- **Provision Persistent Worker & Agent Hosting:** Provision OCI Always Free ARM64 VM (or deploy to a no-card container host such as Hugging Face Spaces with a `/healthz` wrapper) so `scripts/worker.js` and `agent/index.js` run 24/7 in production.
- **Monitor Sarvam AI Credits:** Sarvam provides a finite ₹100 signup bonus; configure billing/alerts before production traffic exhausts STT/TTS credits.

### P1 — Production Reliability
- **Automated Uptime Monitoring & Alerting:** Add external health checks for `/healthz`, `/readyz`, and worker/agent liveness.
- **MongoDB Atlas Backup & Recovery Drill:** Document and test export/restore procedures for `voxora` (M0 tier has no automated continuous snapshots).
- **Live Marathi (`mr-IN`) & Reconnect WebRTC Verification:** Execute opt-in live WebRTC tests specifically for Marathi speech and mid-call network drops.

### P2 — Quality & Optimization
- **Voice Latency Reduction:** Optimize `eouDelayMs` (`2,096 ms` median) and `llmTtftMs` (`2,540 ms` median) measured in Phase 7 live runs.
- **Multi-User Concurrency Load Testing:** Stress-test simultaneous LiveKit sessions and worker lease contention.

### P3 — Future Enhancements
- **Admin Telemetry Dashboard:** Surface `buildTurnTelemetryReport` medians in the UI.
- **Additional Document Formats:** Evaluate Markdown/CSV/HTML ingestion if needed.
