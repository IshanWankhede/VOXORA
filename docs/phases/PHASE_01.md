# PHASE 01: Project Initialization and Express Setup

## Objective
Create a runnable Express 5 CommonJS skeleton with configuration, logging, errors and tests.

## Prerequisites
Node.js 22+ and an empty or existing repository.

Reference docs: ARCHITECTURE, ENVIRONMENT, ERROR_HANDLING, API.

## Scope
- Node >=22 project
- zod-validated config loader
- app/server separation
- request ID, pino logging with redaction, helmet
- AppError, 404 and error handlers
- /healthz
- graceful shutdown
- npm scripts dev:web, start, test, lint

**Not in this phase:** database; views; auth.

## Implementation tasks
- src/app.js exports createApp() without listening; server.js listens and handles SIGTERM/SIGINT
- Config is read once in env.js; other modules never read process.env
- Error handler returns the API.md envelope; stack traces only in logs
- JSON body limit 100 kb
- Commit the lockfile with exact versions

## Files to create
- package.json
- .gitignore
- .env.example
- src/app.js
- src/server.js
- src/config/env.js
- src/utils/{logger,AppError,asyncHandler}.js
- src/middleware/{requestId,errorHandler,notFound}.js
- src/routes/index.js
- tests/unit/env.test.js
- tests/api/health.test.js
- eslint.config.js

## Files to modify
- None

## Backend changes
API: GET /healthz

## Frontend changes
None

## Database changes
None

## LiveKit changes
None in this phase.

## Security considerations
- Redact authorization, cookie, password, token
- .env ignored
- disable x-powered-by

## Testing requirements
- Config fails fast on invalid values without printing them
- health 200
- unknown route 404 envelope
- thrown error yields 500 without stack

## Acceptance criteria
- npm test and lint pass
- server starts and stops cleanly

## Definition of Done
- Acceptance criteria demonstrated with command output.
- New and earlier tests and lint pass.
- `.env.example` and docs updated; no secrets committed.
- No later-phase work.

## Expected outputs
Running skeleton.

## Common mistakes
- Calling listen inside app.js
- using ES module syntax in app code
- adding TypeScript
