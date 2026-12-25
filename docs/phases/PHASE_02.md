# PHASE 02: EJS Dashboard and UI Foundation

## Objective
Build the layout, design tokens and reusable UI states with placeholder pages.

## Prerequisites
Acceptance criteria of PHASE_01 met and approved.

Reference docs: UI_UX_DESIGN, SECURITY.

## Scope
- EJS layout with partials
- sidebar and top bar
- CSS tokens and components
- placeholder pages for all screens in UI_UX_DESIGN.md
- responsive drawer
- empty, loading, error partials

**Not in this phase:** real data; login logic; CDN assets.

## Implementation tasks
- Use EJS include() partials; no extra layout library needed
- Tokens exactly as UI_UX_DESIGN.md
- Sidebar as in UI_UX_DESIGN.md, no mode badge. Placeholder pages show empty states, never invented data
- All scripts external (CSP)

## Files to create
- src/views/layouts/*.ejs
- src/views/partials/*.ejs
- src/views/pages/*.ejs
- public/css/{tokens,base,components}.css
- public/js/{ui,nav}.js
- src/routes/pages.js
- src/controllers/pageController.js
- tests/api/pages.test.js

## Files to modify
- src/app.js (views, static)
- src/routes/index.js

## Backend changes
API: Page routes only

## Frontend changes
All screens in UI_UX_DESIGN.md (login, overview, documents, upload, detail, voice assistant, history, session detail, settings)

## Database changes
None

## LiveKit changes
None in this phase.

## Security considerations
- Only <%= %> for values
- CSP with no unsafe-inline

## Testing requirements
- Every page renders 200
- keyboard drawer open/close (manual)
- check 375, 800, 1280 px

## Acceptance criteria
- All pages render and navigate
- no horizontal scroll at 375 px
- visible focus

## Definition of Done
- Acceptance criteria demonstrated with command output.
- New and earlier tests and lint pass.
- `.env.example` and docs updated; no secrets committed.
- No later-phase work.

## Expected outputs
Navigable static dashboard (temporarily unprotected, local only).

## Common mistakes
- Inline scripts blocked by CSP
- hard-coded colours outside tokens
- CSS frameworks
