# PHASE 14: Browser WebRTC Integration

## Objective
Connect the browser microphone and speaker to the room from the Voice Assistant page.

## Prerequisites
Acceptance criteria of PHASE_13 met and approved.

Reference docs: LIVEKIT, UI_UX_DESIGN, CALL_FLOW, ERROR_HANDLING.

## Scope
- document and language selection
- microphone permission and device selection
- connect and publish
- agent audio playback and autoplay recovery
- mute, end, timer, connection status
- real audio-level visualisation
- error states

**Not in this phase:** real STT/TTS; transcript; RAG.

## Implementation tasks
- Serve the pinned livekit-client UMD build (global LivekitClient) from node_modules on one static route
- Check microphone access before creating the session
- Call startAudio from a click when playback is blocked
- Attach agent audio to an audio element
- Stop all local tracks and disconnect on end and page hide
- 15 s agent-join timeout
- Offer Rejoin or End for an open session

## Files to create
- public/js/voice/{session,media,visualizer,ui}.js
- public/css/voice.css
- src/views/pages/voice.ejs
- tests/e2e/voice.spec.js

## Files to modify
- src/app.js (static route, CSP connect-src, Permissions-Policy)
- pageController
- package.json

## Backend changes
Page route passes ready documents and the server's limits.

## Frontend changes
Full Voice Assistant page (transcript area empty until PHASE_16).

## Database changes
None.

## LiveKit changes
Client Room connect, publish, subscribe, device and reconnect events.

## Security considerations
- No secrets or token in DOM, URL or storage
- microphone only on user action
- textContent only

## Testing requirements
- permission denied, no device, busy device
- mute really stops sending
- end releases the mic
- reload and rejoin
- mobile and desktop manual

## Acceptance criteria
- A user hears the mock agent's audio and every listed error has a recovery path

## Definition of Done
- Acceptance criteria demonstrated with command output.
- New and earlier tests and lint pass.
- `.env.example` and docs updated; no secrets committed.
- No later-phase work.

## Expected outputs
Browser voice connection.

## Common mistakes
- Fake animation unrelated to audio
- loading the SDK from a CDN
- creating a session before permission
