# PHASE 20: Deployment and Production Readiness

## Objective
Deploy both services over HTTPS and make them operable.

## Prerequisites
Acceptance criteria of PHASE_19 met and approved.

Reference docs: DEPLOYMENT, ENVIRONMENT, SECURITY.

## Scope
- production config
- process units
- reverse proxy
- backups
- monitoring
- runbook

**Not in this phase:** Kubernetes; new features.

## Implementation tasks
- trust proxy 1
- secure cookies
- refuse mock providers in production
- block /internal at proxy
- configure the LiveKit webhook
- agent production start command from current docs
- graceful drain

## Files to create
- deploy/{docucall-web.service,docucall-agent.service,Caddyfile}
- scripts/{backup,restore}.sh
- docs/runbooks/operations.md

## Files to modify
- package.json
- README.md
- docs/DEPLOYMENT.md
- .env.example

## Backend changes
Production settings.

## Frontend changes
Verify on desktop and mobile over HTTPS.

## Database changes
Production indexes and backups.

## LiveKit changes
Production LiveKit project, separate keys, webhook URL.

## Security considerations
- Non-root user
- file permissions
- separate production secrets

## Testing requirements
- clean install from runbook
- restore drill
- restart during idle
- smoke conversation

## Acceptance criteria
- A clean host can be deployed from the runbook and hold a grounded conversation

## Definition of Done
- Acceptance criteria demonstrated with command output.
- New and earlier tests and lint pass.
- `.env.example` and docs updated; no secrets committed.
- No later-phase work.

## Expected outputs
Deployable release.

## Common mistakes
- Sleeping free hosts for the agent
- exposing /internal
