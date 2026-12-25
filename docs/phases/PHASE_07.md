# PHASE 07: Document Chunking and Embeddings

## Objective
Chunk text, embed it and store versioned chunks.

## Prerequisites
Acceptance criteria of PHASE_06 met and approved.

Reference docs: DOCUMENT_PROCESSING, DATABASE.

## Scope
- chunker
- embedding adapters mock and gemini
- DocumentChunk model
- versioned activation
- chunk listing
- delete cascade

**Not in this phase:** search.

## Implementation tasks
- Chunk rules and embedding prefixes exactly as DOCUMENT_PROCESSING.md
- Mock embedding is deterministic, normalized, hashed bag of words so ranking is testable
- Verify vector length; insert version n+1, switch activeVersion, delete old
- Use the official @google/genai SDK after checking its current docs

## Files to create
- src/models/DocumentChunk.js
- src/services/chunking.js
- src/adapters/embedding/{index,mock,gemini}.js
- tests/unit/chunking.test.js
- tests/integration/ingestion.test.js

## Files to modify
- ingestionWorker
- documentService
- env.js
- knowledge routes

## Backend changes
API: GET /api/v1/knowledge/documents/:id/chunks

## Frontend changes
Chunk list

## Database changes
documentchunks; documents.activeVersion

## LiveKit changes
None in this phase.

## Security considerations
- API key server-side
- do not log chunk text

## Testing requirements
- sizes and overlap
- Devanagari sentence split
- retry on 429
- failure keeps old version
- delete removes chunks

## Acceptance criteria
- Ready documents have chunkCount equal to stored chunks
- tests use no network

## Definition of Done
- Acceptance criteria demonstrated with command output.
- New and earlier tests and lint pass.
- `.env.example` and docs updated; no secrets committed.
- No later-phase work.

## Expected outputs
Ready, chunked documents.

## Common mistakes
- Aggregating many texts into one vector
- mixing dimensions
