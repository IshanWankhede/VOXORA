# PHASE 09: RAG Pipeline and Grounded Responses

## Objective
Produce grounded text answers with sources and refusals.

## Prerequisites
Acceptance criteria of PHASE_08 met and approved.

Reference docs: RAG_PIPELINE, SECURITY, AI_AGENT.

## Scope
- LLM adapters
- prompt builder
- search tool loop
- grounded answer service
- text test harness CLI
- evaluation runner

**Not in this phase:** voice; conversation state machine.

## Implementation tasks
- One tool: search_documents(query)
- context delimited and labelled as untrusted
- Return {answer, found, sources}
- found=false forces the unavailable message
- shared/ holds pure code used by web and agent

## Files to create
- src/adapters/llm/{index,mock,gemini}.js
- shared/prompts/system.js
- src/services/groundedAnswerService.js
- scripts/ask.js
- scripts/eval-rag.js
- tests/unit/prompt.test.js
- tests/integration/grounding.test.js
- tests/eval/rag.json

## Files to modify
- env.js

## Backend changes
API: None (CLI only)

## Frontend changes
None

## Database changes
None

## LiveKit changes
None in this phase.

## Security considerations
- Injection fixtures
- no other tools exposed

## Testing requirements
- answerable, unanswerable, injection, numbers preserved, LLM timeout

## Acceptance criteria
- Refusal accuracy >= 0.95 and no invented figures on the real-provider eval (opt-in)

## Definition of Done
- Acceptance criteria demonstrated with command output.
- New and earlier tests and lint pass.
- `.env.example` and docs updated; no secrets committed.
- No later-phase work.

## Expected outputs
Grounded answers from the terminal.

## Common mistakes
- Stuffing whole documents into the prompt
- letting the model pick document IDs
