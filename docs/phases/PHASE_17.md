# PHASE 17: RAG Integration with the Voice Agent

## Objective
Ground spoken answers in the session's selected documents.

## Prerequisites
Acceptance criteria of PHASE_16 met and approved.

Reference docs: RAG_PIPELINE, AI_AGENT, API, SECURITY.

## Scope
- internal search endpoint
- search_documents tool
- grounded prompt
- not-found and unavailable handling
- source tracking
- voice evaluation

**Not in this phase:** history pages.

## Implementation tasks
- Scope (userId, documentIds, versions) comes only from the session
- Tool accepts query and topK only
- 3 s timeout
- attach source labels to the reply for PHASE_18
- reuse retrievalService and shared prompts

## Files to create
- agent/tools/searchDocuments.js
- tests/integration/sessionSearch.test.js
- tests/eval/voice-rag.json

## Files to modify
- src/routes/internal.js
- agent/agent.js
- shared/prompts/system.js

## Backend changes
POST /internal/v1/sessions/:sessionId/search.

## Frontend changes
Selected-document chips remain visible during the session.

## Database changes
None.

## LiveKit changes
Function tool registered on the agent.

## Security considerations
- Unknown body fields (such as documentIds) rejected
- retrieved text is untrusted

## Testing requirements
- no leakage from unselected documents
- closed session rejected
- unanswerable and injection
- follow-ups
- Hindi and Marathi questions over English documents

## Acceptance criteria
- Spoken answers are grounded; refusals are correct on the evaluation set

## Definition of Done
- Acceptance criteria demonstrated with command output.
- New and earlier tests and lint pass.
- `.env.example` and docs updated; no secrets committed.
- No later-phase work.

## Expected outputs
Document-aware voice assistant.

## Common mistakes
- Letting the model or browser choose documents
- treating timeout as not found
