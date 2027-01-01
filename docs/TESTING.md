# Testing Guide

VOXORA uses **Node's native test runner (`node:test`)**, **Supertest**, **mongodb-memory-server**, and **Playwright** with strict separation between offline/mocked tests and opt-in live external-service tests.

## Commands ([package.json](file:///d:/Codes/Projects/VOXORA/package.json))

| Command | Scope | External Services Needed? | Latest Verified Result |
|---|---|---|---|
| `npm run lint` | ESLint across repository | No | **Passed** (`0` errors) |
| `npm test` | `tests/unit/*.test.js`, `tests/api/*.test.js`, `tests/integration/*.test.js`, `tests/security/*.test.js` | No (`mongodb-memory-server` + mocks) | **95 tests: 92 passed, 0 failed, 3 skipped** |
| `npm run test:e2e` | Playwright browser suite (`tests/e2e/*.spec.js`) | No (local Express + mocked LiveKit/media) | **6 passed, 0 failed** |
| `npm audit --omit=dev` | Production dependency vulnerability scan | npm registry | **0 vulnerabilities** |
| `RUN_LIVE_VOICE_E2E=true node --test tests/integration/liveVoiceE2E.test.js` | Opt-in live WebRTC + LiveKit Cloud + Sarvam + Gemini + Atlas Vector Search | **Yes** (real `.env` credentials) | Verified in Phase 7 (5 completed live turns) |

## Test Suites

- **Unit (`tests/unit/`):** Environment validation, chunking, language detection (90+ utterances), system prompt & untrusted context escaping, VAD & turn controller, telemetry summary (`telemetrySummary.test.js`), deployment/Vercel config (`deployConfig.test.js`).
- **API (`tests/api/`):** Auth/OTP/JWT/refresh-rotation/CSRF, documents CRUD & quotas, signed direct Cloudinary upload validation (`directUpload.test.js`), internal telemetry security (`telemetry.test.js`), voice selector (`voiceSelector.test.js`), voice sessions.
- **Security (`tests/security/`):** Security headers, CSP `connect-src`, unauthenticated `401` across all admin & internal routes, prompt-injection sanitization.
- **Integration (`tests/integration/`):** Grounding, session search, agent conversation flows, ingestion worker leases/retries, plus opt-in `liveVoiceE2E.test.js`.
- **Browser E2E (`tests/e2e/`):** `auth.spec.js`, `documents.spec.js`, `voice-session.spec.js`, `voice-selector.spec.js`, `conversation-history.spec.js`, `voice-failures.spec.js`.

## Known Skipped Tests & Verification Boundaries
- The **3 skipped tests** in ordinary `npm test` are intentional opt-in live tests (requiring `RUN_LIVE_VOICE_E2E=true` or live speech/API keys) so CI stays fast and free.
- **Important:** Passing `npm test` and `npm run test:e2e` proves web/API, auth, upload, and UI correctness with mocked LiveKit/AI providers; it does **not** by itself verify live audio quality or regional Marathi voice turns without running live WebRTC tests.
