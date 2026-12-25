# PHASE 05: Document Upload and Validation

## Objective
Accept, validate, deduplicate, store, list and delete documents.

## Prerequisites
Acceptance criteria of PHASE_04 met and approved.

Reference docs: DOCUMENT_PROCESSING, API, DATABASE, SECURITY.

## Scope
- Document model
- Multer upload
- signature/size/zip checks
- storage adapter (local)
- list, detail, status, delete
- upload UI

**Not in this phase:** text extraction; reprocess.

## Implementation tasks
- Order: auth, CSRF header, rate limit, Multer, signature, hash, unique insert, move file
- Uploaded documents stay status queued
- Delete file and record idempotently; chunk deletion is added in PHASE_07

## Files to create
- src/models/Document.js
- src/adapters/storage/localStorage.js
- src/services/documentService.js
- src/utils/fileSignature.js
- src/controllers/documentController.js
- src/routes/api/documents.js
- public/js/documents.js
- tests/api/documents.test.js
- tests/fixtures/

## Files to modify
- src/routes/index.js
- documents views
- env.js
- .gitignore

## Backend changes
API: POST/GET/DELETE /api/v1/documents, GET :id, :id/status

## Frontend changes
Documents, upload, detail

## Database changes
documents

## LiveKit changes
None in this phase.

## Security considerations
- Random storage keys
- files outside public
- temp cleanup
- DOCX uncompressed limit

## Testing requirements
- each type
- renamed executable
- oversize
- duplicate and concurrent duplicate
- zip bomb
- cross-user 404

## Acceptance criteria
- Status codes match API.md
- no orphan files after failures

## Definition of Done
- Acceptance criteria demonstrated with command output.
- New and earlier tests and lint pass.
- `.env.example` and docs updated; no secrets committed.
- No later-phase work.

## Expected outputs
Managed uploads.

## Common mistakes
- Trusting MIME or extension
- using original filename in paths
