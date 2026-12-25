# PHASE 11: Multilingual Language Detection

## Objective
Choose the reply language with switching and hysteresis.

## Prerequisites
Acceptance criteria of PHASE_10 met and approved.

Reference docs: MULTILINGUAL_VOICE, TESTING.

## Scope
- detector
- marker lists
- explicit switch requests
- lock
- labelled dataset

**Not in this phase:** speech providers; translation services.

## Implementation tasks
- Apply MULTILINGUAL_VOICE.md rules in order
- detect({text,providerLang,current,locked}) returns {language,confidence,reason}
- dataset of at least 90 utterances

## Files to create
- shared/language/{detect,markers,policy}.js
- tests/unit/language.test.js
- tests/eval/language.json

## Files to modify
- shared/conversation/state.js
- prompt builder

## Backend changes
API: None

## Frontend changes
None

## Database changes
voicesessions.languagesUsed (model arrives in PHASE_13).

## LiveKit changes
None in this phase.

## Security considerations
- No logging of raw utterances

## Testing requirements
- all dataset rows
- short words
- code mix
- missing and wrong provider codes

## Acceptance criteria
- Accuracy >= 0.9 on a held-out third of the set

## Definition of Done
- Acceptance criteria demonstrated with command output.
- New and earlier tests and lint pass.
- `.env.example` and docs updated; no secrets committed.
- No later-phase work.

## Expected outputs
Language policy library.

## Common mistakes
- Equating Devanagari with Hindi
- switching on English nouns
