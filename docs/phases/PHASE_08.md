# PHASE 08: Vector Database and Semantic Retrieval

## Objective
Search authorized chunks through a replaceable vector store.

## Prerequisites
Acceptance criteria of PHASE_07 met and approved.

Reference docs: RAG_PIPELINE, DATABASE, API.

## Scope
- memory and atlas stores
- index creation script
- retrieval service
- admin search endpoint and panel
- calibration script

**Not in this phase:** LLM answers.

## Implementation tasks
- Index definition from DATABASE.md; poll until queryable
- Filter by user, document and activeVersion inside the search stage
- Apply score threshold and context cap
- Atlas and cosine scores may be on different scales; calibrate each

## Files to create
- src/adapters/vector/{index,memory,atlas}.js
- src/services/retrievalService.js
- src/controllers/knowledgeController.js
- src/routes/api/knowledge.js
- scripts/create-vector-index.js
- scripts/calibrate-retrieval.js
- tests/integration/retrieval.test.js
- tests/eval/retrieval.json

## Files to modify
- env.js
- document detail view

## Backend changes
API: POST /api/v1/knowledge/search

## Frontend changes
Search test panel

## Database changes
vector index chunk_vector_index

## LiveKit changes
None in this phase.

## Security considerations
- Never search without an explicit non-empty document list

## Testing requirements
- scope isolation
- old versions excluded
- empty result
- cross-language cases
- opt-in Atlas test

## Acceptance criteria
- hit@5 >= 0.85 with real embeddings (opt-in)
- no out-of-scope results ever

## Definition of Done
- Acceptance criteria demonstrated with command output.
- New and earlier tests and lint pass.
- `.env.example` and docs updated; no secrets committed.
- No later-phase work.

## Expected outputs
Working scoped search.

## Common mistakes
- Post-filtering after search
- fixed threshold without calibration
