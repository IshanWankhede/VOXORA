# Voice Session Flow
(File name kept for continuity; "call" now means nothing more than a browser voice session.)

## Start
1. Page loads ready documents. User selects 1-5 and a language.
2. Click **Start**: `getUserMedia` check first, so a permission failure creates no session.
3. `POST /api/v1/sessions`: authenticate, validate ownership and readiness, create `pending` session (unique open session per user), mint token.
4. Browser connects, publishes microphone. Room creation dispatches the agent.
5. Agent fetches context → `agent-joined` → waits for the expected participant → `activate` → greets.

## States
| From | To | Trigger |
|---|---|---|
| pending | active | activate |
| pending | expired | no activation within 120 s |
| pending | completed | user ends |
| pending/active | failed | unrecoverable error |
| active | completed | user, agent, idle, max duration, disconnect beyond grace |

Transitions are conditional updates; the first terminal one wins and unsets `isOpen`.

## Browser UI states
`idle → requesting_mic → connecting → waiting_for_agent → listening ⇄ thinking ⇄ speaking → ending → ended`, plus `muted`, `reconnecting`, `error`.

## Reconnection and reload
Network blips use the client's reconnection. A reload within grace calls `/token` for the same session; the UI offers "Rejoin" or "End".

## Cleanup (every 60 s)
Expire stale pending sessions; close over-long or roomless active sessions; delete leftover rooms; purge expired history.
