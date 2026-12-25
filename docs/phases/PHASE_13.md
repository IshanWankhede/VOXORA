# PHASE 13: Secure Room and Token Management

## Objective
Create authorized voice sessions, short-lived tokens with agent dispatch, and the session-context contract.

## Prerequisites
Acceptance criteria of PHASE_12 met and approved.

Reference docs: DATABASE, API, LIVEKIT, SECURITY, CALL_FLOW.

## Scope
- VoiceSession model
- create, token, end, list, detail
- token service
- state transitions
- internal context, agent-joined, activate, events
- LiveKit webhook
- cleanup job
- audit

**Not in this phase:** browser UI; speech; retrieval.

## Implementation tasks
- sessionId = crypto.randomUUID(); roomName vs_<sessionId>; identity u_<userId>_<sessionId>
- Token exactly as LIVEKIT.md with dispatch metadata {sessionId} only
- All transitions conditional updates in sessionState
- Agent verifies room and identity before greeting and leaves on any error
- Delete the room on end, ignoring not-found
- Mount raw body for the webhook before JSON parsing

## Files to create
- src/models/{VoiceSession,SessionEvent}.js
- src/services/{voiceSessionService,sessionState,tokenService}.js
- src/adapters/livekit/index.js
- src/controllers/sessionController.js
- src/routes/api/sessions.js
- src/routes/webhooks.js
- src/jobs/sessionCleanup.js
- tests/api/sessions.test.js
- tests/unit/{token,sessionState}.test.js

## Files to modify
- src/routes/internal.js
- agent/agent.js
- documentService (block delete/reprocess while in use)
- src/app.js

## Backend changes
POST /api/v1/sessions, /token, /end, GET list and detail; internal context, agent-joined, activate, events; POST /webhooks/livekit.

## Frontend changes
None beyond what tests need.

## Database changes
voicesessions with partial unique index; sessionevents with TTL.

## LiveKit changes
Access tokens with room grants and RoomConfiguration dispatch; deleteRoom; WebhookReceiver.

## Security considerations
- Ownership on every query
- token never stored or logged
- no-store
- rate limits
- ignore client-supplied identity or room

## Testing requirements
- decode token and assert grants, TTL, dispatch
- cross-user 404
- parallel create gives one session
- expired and closed sessions
- bad webhook signature
- duplicate events

## Acceptance criteria
- Only the owner of ready documents gets a token; one open session per user

## Definition of Done
- Acceptance criteria demonstrated with command output.
- New and earlier tests and lint pass.
- `.env.example` and docs updated; no secrets committed.
- No later-phase work.

## Expected outputs
Secure session backend.

## Common mistakes
- Accepting roomName or identity from the browser
- putting document IDs in metadata
- long TTL
