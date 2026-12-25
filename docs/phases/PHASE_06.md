# PHASE 06: PDF, DOCX and TXT Extraction

## Objective
Extract and normalize text in a leased background job.

## Prerequisites
Acceptance criteria of PHASE_05 met and approved.

Reference docs: DOCUMENT_PROCESSING, ERROR_HANDLING.

## Scope
- job worker
- three extractors in a worker thread
- normalizer
- failure codes and warnings
- reprocess endpoint
- preview

**Not in this phase:** chunking; embeddings; OCR.

## Implementation tasks
- Atomic claim and lease per DOCUMENT_PROCESSING.md
- Store normalized text as a private file storage/<key>.txt for chunking
- Until PHASE_07, success leaves status processing with stage chunk and the lease cleared; the worker must not reclaim that stage
- Verify pdf-parse v2 methods from installed types

## Files to create
- src/jobs/ingestionWorker.js
- src/services/extraction/{index,pdf,docx,txt,normalize}.js
- src/services/extraction/worker.js
- tests/unit/normalize.test.js
- tests/integration/extraction.test.js

## Files to modify
- src/server.js (start/stop worker)
- documentService
- Document model
- document detail view

## Backend changes
API: POST :id/reprocess; preview in detail

## Frontend changes
Status badges, polling, preview

## Database changes
documents (stage, error, warnings, charCount)

## LiveKit changes
None in this phase.

## Security considerations
- Parser time and memory limits
- never execute embedded content
- escape preview

## Testing requirements
- good, empty, scanned, corrupt, encrypted, low text, Devanagari, crash recovery

## Acceptance criteria
- Each fixture yields the documented result
- restart resumes queued work

## Definition of Done
- Acceptance criteria demonstrated with command output.
- New and earlier tests and lint pass.
- `.env.example` and docs updated; no secrets committed.
- No later-phase work.

## Expected outputs
Extracted normalized text.

## Common mistakes
- Blocking the event loop
- marking ready before indexing exists
