# Decisions

| # | Decision | Status |
|---|---|---|
| 1 | Modular monolith plus separate agent worker | Active |
| 2 | Agent uses internal HTTP, no database access | Active |
| 3 | Mongo-leased ingestion jobs | Active |
| 4 | Atlas Vector Search, memory fallback | Active |
| 5 | Gemini LLM and embeddings | Active |
| 6 | Sarvam STT and TTS behind adapters | Active |
| 7 | Agent dials after a one-time claim | **Superseded by 12**: nothing is dialled |
| 8 | Server sessions for web login | Active |
| 9 | Local private file storage | Active |
| 10 | No audio recording | Active |
| 11 | Consent record mandatory before dialling | **Superseded by 12**: the user starts their own session |
| 12 | Browser WebRTC replaces outbound PSTN | Accepted 2026-12-25 |
| 13 | Dispatch through the access token | Active |
| 14 | Transcripts saved by default, with notice, TTL and delete (was opt-in) | Active |

## ADR-012: Replace outbound PSTN calling with browser-based WebRTC voice sessions
**Context.** A student portfolio project. Renting an Indian number on Plivo requires an India data-region account and business KYC, and domestic calling is for business use.

**Previous architecture.** Express created a call; LiveKit agent dialled through LiveKit SIP and a Plivo Zentrunk trunk to the PSTN, gated by consent records, with mock and browser test modes.

**New architecture.** The browser joins a LiveKit room over WebRTC; the agent joins the same room. Express issues tokens and authorizes document access.

**Reasons.** Buildable and demonstrable by an individual; no telephony KYC or per-minute telephone charges; less regulatory surface; the RAG and multilingual value is unchanged.

**Benefits.** Fewer services and secrets; no phone-number data; wideband browser audio; simple testing.

**Limitations.** Users need a browser, microphone and network; cannot reach someone by phone; results depend on the user's device; LiveKit and AI providers still have quotas.

**Consequences.** Removed consent, dialing, SIP, phone storage and calling-window logic. `calls` became `voicesessions`. Phases 12-20 rewritten; 1-11 lightly edited. Old Plivo research is kept in [archive](archive/PLIVO_TELEPHONY.md).

**Future options.** If an eligible organisation ever needs phone access, LiveKit supports SIP: the agent, RAG and language layers could be reused, and a new ADR, compliance review and phases would be required. Nothing in current work should be built for it.

## Verification status
| Item | Status |
|---|---|
| Token room config dispatch | Implemented and unit-tested (`tests/unit/token.test.js`) |
| `lk.agent.state`, `lk.transcription` | Wired in `agent/agent.js` and `public/js/voice/` |
| `livekit-client` 2.26.3 browser integration | Implemented in `public/js/voice/` |
| Sarvam `en-IN`/`hi-IN`/`mr-IN` Node plugin | Adapter unit-tested (`tests/unit/providers.test.js`); live test opt-in (`RUN_LIVE_TESTS=1`) |
| Voice quality, latency, mobile Safari/iOS compatibility | Requires live-key & device verification |

## References
- https://docs.livekit.io/agents/server/agent-dispatch/
- https://docs.livekit.io/frontends/reference/tokens-grants.md
- https://docs.livekit.io/deploy/ports-firewall
- https://docs.livekit.io/reference/agents-js
- https://docs.livekit.io/agents/models/stt/sarvam.md
- https://docs.livekit.io/agents/models/tts/sarvam.md
- https://github.com/livekit/agents-js/blob/main/plugins/sarvam/README.md
- https://www.mongodb.com/docs/search/deployment/feature-compatibility/
- https://ai.google.dev/gemini-api/docs/embeddings
- https://aistudio.google.com/docs/deprecations

Consult before implementing (not re-read for this revision): https://docs.livekit.io/reference/client-sdk-js/ , https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia , https://expressjs.com , https://mongoosejs.com/docs/
