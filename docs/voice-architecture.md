# Real-Time Voice Architecture

VOXORA delivers low-latency browser voice conversations using **LiveKit WebRTC**, **Silero VAD**, **Sarvam AI** (STT/TTS), **Google Gemini** (LLM), and a **Three.js** audio-reactive 3D character.

## Key Files

- **Agent Entrypoint & Worker:** [agent/index.js](file:///d:/Codes/Projects/VOXORA/agent/index.js), [agent/agent.js](file:///d:/Codes/Projects/VOXORA/agent/agent.js), [agent/turnHandlers.js](file:///d:/Codes/Projects/VOXORA/agent/turnHandlers.js)
- **Providers:** [agent/providers/stt.js](file:///d:/Codes/Projects/VOXORA/agent/providers/stt.js), [agent/providers/tts.js](file:///d:/Codes/Projects/VOXORA/agent/providers/tts.js), [agent/providers/llm.js](file:///d:/Codes/Projects/VOXORA/agent/providers/llm.js), [agent/providers/vad.js](file:///d:/Codes/Projects/VOXORA/agent/providers/vad.js)
- **Session & Token Services:** [src/services/voiceSessionService.js](file:///d:/Codes/Projects/VOXORA/src/services/voiceSessionService.js), [src/services/tokenService.js](file:///d:/Codes/Projects/VOXORA/src/services/tokenService.js), [src/services/sessionState.js](file:///d:/Codes/Projects/VOXORA/src/services/sessionState.js)
- **Browser Voice & 3D Character:** [public/js/voice/session.js](file:///d:/Codes/Projects/VOXORA/public/js/voice/session.js), [public/js/voice/ui.js](file:///d:/Codes/Projects/VOXORA/public/js/voice/ui.js), [public/js/three/](file:///d:/Codes/Projects/VOXORA/public/js/three/character-controller.js)

## Voice Session Lifecycle

1. **Setup & Document Selection (`/voice`):**
   - `GET /voice` renders with `Cache-Control: no-store`, and `public/js/voice/session.js` dynamically fetches `GET /api/v1/documents?status=ready&limit=100` on load and `pageshow`.
2. **Room Creation & Agent Dispatch:**
   - `POST /api/v1/sessions` validates 1–5 `ready` documents owned by the user, enforces one open session per user, creates the LiveKit room, and dispatches `VOXORA-agent` with `{ sessionId }` metadata.
   - `POST /api/v1/sessions/:sessionId/token` mints a short-lived LiveKit participant JWT (`TOKEN_TTL_SECONDS=600`).
3. **Parallel Agent Join & Activation:**
   - [agent/agent.js](file:///d:/Codes/Projects/VOXORA/agent/agent.js) verifies session context via `GET /internal/v1/sessions/:sessionId`, then runs `POST /agent-joined` and `ctx.connect(undefined, AutoSubscribe.AUDIO_ONLY)` in parallel (`Promise.all`).
4. **Audio Pipeline & Barge-In:**
   - **STT:** Sarvam `saaras:v3`
   - **LLM:** Google Gemini (e.g. `gemini-3.5-flash-lite`)
   - **TTS:** Sarvam `bulbul:v3` (WebSocket streaming with clause-aware sentence tokenizer)
   - **Turn Handling (`DEFAULT_TURN_HANDLING`):** `minDuration: 600`, `minWords: 1`, `falseInterruptionTimeout: 1500` with resumption, `endpointing: { mode: 'fixed', minDelay: 500, maxDelay: 3000 }`, `preemptiveGeneration: true`.
5. **Multilingual Policy:**
   - Supports `auto`, `en-IN`, `hi-IN`, `mr-IN` via [shared/language/](file:///d:/Codes/Projects/VOXORA/shared/language/detect.js), updating `tts.updateOptions({ targetLanguageCode })` and system instructions dynamically while ignoring short acknowledgments.
6. **Observability (`turn_telemetry`):**
   - Because `@livekit/agents` runs jobs in forked subprocesses, [agent/agent.js](file:///d:/Codes/Projects/VOXORA/agent/agent.js) posts structured `turn_telemetry` events (`speech_end`, `stt_final`, `eou`, `rag_search`, `llm`, `tts`, `first_audio_speaking`, `barge_in`, `turn_complete`) to `POST /internal/v1/sessions/:sessionId/events` (persisted in `SessionEvent`, analyzed by [src/utils/telemetrySummary.js](file:///d:/Codes/Projects/VOXORA/src/utils/telemetrySummary.js)).
7. **Parallel Cleanup:**
   - `endSession()` closes the session in MongoDB and runs `livekit.deleteRoom`, `invalidateUserAnalytics`, and `recordEvent` via `Promise.allSettled`.
