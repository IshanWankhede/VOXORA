# PHASE 18: Session Monitoring and Transcripts

## Objective
Persist conversations and provide history, details and dashboard figures.

## Prerequisites
Acceptance criteria of PHASE_17 met and approved.

Reference docs: DATABASE, API, UI_UX_DESIGN, SECURITY.

## Scope
- ConversationMessage model
- idempotent batch save from the agent
- history, detail, transcript, delete
- dashboard analytics
- retention
- pre-session notice

**Not in this phase:** audio recording; feedback.

## Implementation tasks
- Save from conversation_item_added with a stable messageId and seq; flag interrupted replies
- Retry three times; flush on close
- Delete removes messages and events then session
- Analytics: documents, sessions, minutes, sessions per day for 14 days

## Files to create
- src/models/ConversationMessage.js
- src/services/{transcriptService,analyticsService}.js
- public/js/history.js
- tests/api/transcripts.test.js

## Files to modify
- agent/agent.js
- src/routes/internal.js
- sessions routes
- sessionCleanup
- history, detail, overview, voice views

## Backend changes
Internal messages endpoint; GET messages; DELETE session.

## Frontend changes
History, session detail, overview, notice before Start.

## Database changes
conversationmessages with TTL; session metadata.

## LiveKit changes
Agent conversation events only.

## Security considerations
- Owner-only
- escaped output
- audit views and deletes
- no message text in logs

## Testing requirements
- duplicate batches
- interrupted turns
- crash mid-session keeps saved messages
- delete and retention
- cross-user

## Acceptance criteria
- Transcript matches the conversation and figures match seeded data

## Definition of Done
- Acceptance criteria demonstrated with command output.
- New and earlier tests and lint pass.
- `.env.example` and docs updated; no secrets committed.
- No later-phase work.

## Expected outputs
History and monitoring.

## Common mistakes
- Saving only at session end
- relying on TTL for immediate deletion
