# PHASE 15: Speech-to-Text and Text-to-Speech Integration

## Objective
Plug Sarvam speech, VAD and the Gemini LLM into the agent.

## Prerequisites
Acceptance criteria of PHASE_14 met and approved.

Reference docs: MULTILINGUAL_VOICE, ERROR_HANDLING, ENVIRONMENT.

## Scope
- Sarvam STT and TTS
- Silero VAD
- Gemini LLM adapter
- fixed or auto language from session
- latency metric
- manual speech matrix

**Not in this phase:** document retrieval; transcript persistence.

## Implementation tasks
- Pin @livekit/agents and all plugins to one version
- STT saaras:v3 with languageCode 'unknown' for auto
- TTS bulbul:v3 with targetLanguageCode
- Check installed types for every option
- Keep mock providers selectable

## Files to create
- agent/providers/{sarvamStt,sarvamTts,geminiLlm,vad}.js
- docs/test-results/speech.md

## Files to modify
- agent/providers/{stt,tts,llm}.js
- agent/agent.js
- package.json
- env.js

## Backend changes
Accept first_audio and error events.

## Frontend changes
None.

## Database changes
voicesessions.metadata models and latency.

## LiveKit changes
AgentSession configured with VAD, STT, LLM, TTS.

## Security considerations
- Keys only in the agent environment
- no transcripts in logs
- demo data only

## Testing requirements
- provider selection unit tests
- opt-in live test
- manual figures, names and noise in three languages

## Acceptance criteria
- Speech is recognised and spoken in en, hi and mr; results recorded honestly

## Definition of Done
- Acceptance criteria demonstrated with command output.
- New and earlier tests and lint pass.
- `.env.example` and docs updated; no secrets committed.
- No later-phase work.

## Expected outputs
Real speech in the room.

## Common mistakes
- Using Python-only realtime classes
- mixing package versions
