# PHASE 12: LiveKit Server and Agent Setup

## Objective
Run a LiveKit server (Cloud or local) and a registered agent worker that can join a room with mock providers.

## Prerequisites
Acceptance criteria of PHASE_11 met and approved.

Reference docs: LIVEKIT, ARCHITECTURE, API.

## Scope
- env for LiveKit
- agent worker with agentName
- minimal entrypoint that joins and logs lifecycle
- mock STT, LLM, TTS adapters
- internal API client and service-token middleware skeleton
- setup guide

**Not in this phase:** sessions and tokens; browser code; real speech.

## Implementation tasks
- Read current LiveKit Agents JS docs for server options and entrypoint
- Keep CommonJS; require() the ES packages on Node 22
- Mock adapters implement the framework's base classes as documented, or emit a generated tone
- Internal client sends the bearer token with a 5 s timeout
- Dispatch manually with the LiveKit CLI to test

## Files to create
- agent/index.js
- agent/agent.js
- agent/webClient.js
- agent/providers/{stt,llm,tts}.js
- src/middleware/serviceAuth.js
- src/routes/internal.js
- docs/runbooks/livekit-setup.md
- tests/unit/providers.test.js
- tests/api/serviceAuth.test.js

## Files to modify
- package.json (dev:agent, pinned LiveKit packages)
- src/config/env.js
- src/app.js

## Backend changes
Internal router with authentication only (no session endpoints yet).

## Frontend changes
None.

## Database changes
None.

## LiveKit changes
Project keys or `livekit-server --dev`; worker registration under AGENT_NAME; explicit dispatch.

## Security considerations
- Secrets in env only
- constant-time token comparison
- dev keys never in production

## Testing requirements
- missing env fails fast
- wrong or absent internal token 401
- manual: CLI dispatch joins and leaves cleanly

## Acceptance criteria
- Worker registers and joins a dispatched test room; no errors on shutdown

## Definition of Done
- Acceptance criteria demonstrated with command output.
- New and earlier tests and lint pass.
- `.env.example` and docs updated; no secrets committed.
- No later-phase work.

## Expected outputs
A running agent worker.

## Common mistakes
- Relying on automatic dispatch
- inventing Agents APIs
- unpinned or brand-new releases
