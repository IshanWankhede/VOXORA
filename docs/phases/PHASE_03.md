# PHASE 03: MongoDB and Mongoose Integration

## Objective
Connect to MongoDB with safe settings, readiness and test infrastructure.

## Prerequisites
Acceptance criteria of PHASE_01 met and approved.

Reference docs: DATABASE, DEPLOYMENT, ERROR_HANDLING.

## Scope
- connection module
- sanitizeFilter
- /readyz
- test database helper
- index sync script

**Not in this phase:** auth; business models.

## Implementation tasks
- Connect before listening with 5 s serverSelectionTimeoutMS
- autoIndex off in production; db:indexes creates indexes for registered models
- readyz reports mongo up/down only
- Models are added by the phase that first needs them

## Files to create
- src/config/db.js
- scripts/db-indexes.js
- tests/helpers/db.js
- tests/integration/db.test.js

## Files to modify
- src/server.js
- src/config/env.js
- src/routes/index.js
- package.json

## Backend changes
API: GET /readyz

## Frontend changes
None

## Database changes
Connection only

## LiveKit changes
None in this phase.

## Security considerations
- Never log the URI
- least-privilege DB user

## Testing requirements
- connect/disconnect
- readyz 503 when disconnected
- sanitizeFilter blocks {$ne:null} input

## Acceptance criteria
- Tests run on mongodb-memory-server with no external DB

## Definition of Done
- Acceptance criteria demonstrated with command output.
- New and earlier tests and lint pass.
- `.env.example` and docs updated; no secrets committed.
- No later-phase work.

## Expected outputs
Database-ready app.

## Common mistakes
- Creating all models early
- assuming memory server supports $vectorSearch
