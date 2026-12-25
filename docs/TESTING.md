# Testing

`node:test`, `supertest`, `mongodb-memory-server`, Playwright. Default `npm test` uses mocks and no network. Opt-in: `RUN_ATLAS_TESTS=1`, `RUN_LIVE_TESTS=1`.

| Layer | Covers |
|---|---|
| Unit | validators, chunker, language policy, conversation rules, state transitions |
| API | every endpoint incl. ownership, CSRF, limits |
| Token | decode JWT; assert identity, room, grants, TTL, dispatch metadata |
| RAG | 40+ items incl. unanswerable and injection |
| Language | 90+ labelled utterances |
| Agent | scripted sessions with mock providers and a fake session |
| LiveKit integration | local `livekit-server --dev` |
| Browser e2e | Chromium with fake media-device flags and permission grant/deny; confirm flags against current Playwright docs |
| Manual voice matrix | en/hi/mr/Hinglish; interruption, noise, figures, silence; Chrome, Firefox, Safari, Android, iOS |

## Acceptance
| Feature | Criterion |
|---|---|
| Upload | each fixture gives its specified result |
| Retrieval | hit@5 ≥0.85, nothing outside selection |
| Grounding | refusal ≥0.95, no invented figures |
| Language | ≥0.9 on held-out set |
| Session | parallel creates give one open session |
| Voice | interruption stops audio; latency recorded |

## Edge cases
Double-click start; two tabs; reload mid-answer; delete a selected document; mic unplugged; token expired before connect; worker offline; switch language mid-sentence.
