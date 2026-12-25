# PHASE 10: AI Agent Core and Conversation Logic

## Objective
Implement conversation policy independent of audio.

## Prerequisites
Acceptance criteria of PHASE_09 met and approved.

Reference docs: AI_AGENT, CALL_FLOW.

## Scope
- fixed greeting in en/hi/mr
- conversation state
- silence, unclear, repeat, stop and goodbye rules
- idle and max duration
- end reasons
- text simulator

**Not in this phase:** audio; language detection.

## Implementation tasks
- Pure functions: (state,event) -> {state,actions}
- 'stop' halts the reply but keeps the session; goodbye phrases end it
- history capped to 12 turns
- end reasons exactly as the voicesessions enum

## Files to create
- shared/conversation/{policy,state,messages,intents}.js
- scripts/simulate.js
- tests/unit/conversation.test.js

## Files to modify
- shared/prompts/system.js
- groundedAnswerService (history)

## Backend changes
API: None

## Frontend changes
None

## Database changes
None

## LiveKit changes
None in this phase.

## Security considerations
- Always identify as AI
- honour stop immediately

## Testing requirements
- every row of the AI_AGENT behaviour table

## Acceptance criteria
- Simulator shows the AI greeting first and correct endings

## Definition of Done
- Acceptance criteria demonstrated with command output.
- New and earlier tests and lint pass.
- `.env.example` and docs updated; no secrets committed.
- No later-phase work.

## Expected outputs
Testable conversation engine.

## Common mistakes
- Model-generated greeting
- treating every 'stop' as ending the session
