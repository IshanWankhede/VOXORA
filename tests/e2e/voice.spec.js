'use strict';

/**
 * Browser E2E scaffold for Phase 14 (requires Playwright installed and a running app + LiveKit server).
 * Run with: RUN_E2E_TESTS=1 node --test tests/e2e/voice.spec.js
 *
 * Manual / Playwright checklist:
 * 1. Permission denied -> shows MIC_DENIED guidance + Retry; no POST /api/v1/sessions sent.
 * 2. No microphone -> shows MIC_MISSING guidance + Retry.
 * 3. Busy microphone -> shows MIC_BUSY guidance + Retry.
 * 4. Mute -> calls setMicrophoneEnabled(false) and sets aria-pressed="true".
 * 5. End session -> stops all local tracks, disconnects Room, calls POST /end.
 * 6. Reload with open session -> shows Rejoin / End banner.
 * 7. Responsive check at 375px, 800px, 1280px with zero horizontal overflow.
 */
const test = require('node:test');

test('voice assistant browser e2e (requires Playwright + live server)', { skip: process.env.RUN_E2E_TESTS !== '1' }, async () => {
  throw new Error('Playwright browser runner is not installed in this environment.');
});
