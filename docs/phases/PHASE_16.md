# PHASE 16: Real-Time Voice Conversation

## Objective
Make turns natural: policy, language switching, barge-in, silence, states and live transcript.

## Prerequisites
Acceptance criteria of PHASE_15 met and approved.

Reference docs: AI_AGENT, MULTILINGUAL_VOICE, CALL_FLOW, UI_UX_DESIGN.

## Scope
- wire shared conversation and language modules
- greeting
- barge-in
- idle and max duration
- end_session tool
- disconnect grace
- listening/thinking/speaking indicators
- live transcript

**Not in this phase:** retrieval; database transcript.

## Implementation tasks
- Update TTS language before each reply
- Browser reads lk.agent.state and lk.transcription stream, replacing interim segments by lk.segment_id
- Until PHASE_17 the prompt forbids document facts and says document search is not connected

## Files to create
- agent/turnHandlers.js
- agent/tools/endSession.js
- public/js/voice/transcript.js
- tests/integration/agentConversation.test.js

## Files to modify
- agent/agent.js
- public/js/voice/{session,ui}.js

## Backend changes
language_changed and ended events; limits from context.

## Frontend changes
Indicators and transcript panel.

## Database changes
voicesessions.languagesUsed, endReason.

## LiveKit changes
Agent session events, interruption handling, state attribute and transcription text streams.

## Security considerations
- textContent for transcripts
- end_session cannot affect other sessions

## Testing requirements
- interrupt mid-reply
- stop and goodbye
- idle and max timeout
- switch across languages keeps context
- reconnect within and after grace

## Acceptance criteria
- Interruption stops audio; indicators match real state

## Definition of Done
- Acceptance criteria demonstrated with command output.
- New and earlier tests and lint pass.
- `.env.example` and docs updated; no secrets committed.
- No later-phase work.

## Expected outputs
A natural multilingual conversation.

## Common mistakes
- Guessing state in the browser instead of reading the attribute
- losing history on language switch
