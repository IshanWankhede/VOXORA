/* global window, document */
'use strict';

const { test, expect } = require('@playwright/test');
const { startE2EServer, loginInBrowser } = require('./helpers/server');

let env;

test.beforeAll(async () => {
  env = await startE2EServer();
});

test.afterAll(async () => {
  if (env) {
    await env.stop();
  }
});

test('voice session lifecycle, UI states, character container, mute, end session, and responsive viewports', async ({ browser }) => {
  const ctx = await browser.newContext({ permissions: ['microphone'] });
  const page = await ctx.newPage();

  const doc = await env.seedReadyDocument(
    env.owner.id,
    'voice-lifecycle-e2e.txt',
    'Project Aurora has a maintenance budget of INR 47,500.'
  );
  const docId = String(doc._id);

  // Intercept /vendor/livekit-client.umd.js so the real UMD bundle does not overwrite our mock Room
  await page.route('**/vendor/livekit-client.umd.js', async (route) => {
    await route.fulfill({
      contentType: 'application/javascript',
      body: `
        (function() {
          class MockRoom {
            constructor() {
              this.handlers = new Map();
              this.remoteParticipants = new Map();
              this.localParticipant = {
                trackPublications: new Map(),
                setMicrophoneEnabled: async () => true,
              };
              window.__mockRoom = this;
            }
            on(event, fn) {
              if (!this.handlers.has(event)) this.handlers.set(event, []);
              this.handlers.get(event).push(fn);
            }
            emit(event, ...args) {
              for (const fn of this.handlers.get(event) || []) fn(...args);
            }
            async connect() {
              this.remoteParticipants.set('agent-1', {
                identity: 'voxora-agent',
                attributes: { 'lk.agent.state': 'listening' },
              });
              setTimeout(() => {
                this.emit('participantAttributesChanged', { 'lk.agent.state': 'listening' }, { identity: 'voxora-agent' });
              }, 50);
            }
            async disconnect() {}
          }
          window.LivekitClient = {
            Room: MockRoom,
            RoomEvent: {
              TrackSubscribed: 'trackSubscribed',
              TrackUnsubscribed: 'trackUnsubscribed',
              ParticipantConnected: 'participantConnected',
              ParticipantDisconnected: 'participantDisconnected',
              ParticipantAttributesChanged: 'participantAttributesChanged',
              Reconnecting: 'reconnecting',
              Reconnected: 'reconnected',
              Disconnected: 'disconnected',
              AudioPlaybackStatusChanged: 'audioPlaybackStatusChanged',
            },
            Track: { Kind: { Audio: 'audio' } },
          };
        })();
      `,
    });
  });

  await page.addInitScript(() => {
    const fakeTrack = { kind: 'audio', stop() {}, enabled: true };
    const fakeStream = { getTracks: () => [fakeTrack], getAudioTracks: () => [fakeTrack] };
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: async () => fakeStream,
        enumerateDevices: async () => [{ kind: 'audioinput', deviceId: 'mock-mic-1', label: 'Mock Mic' }],
      },
    });
  });

  await loginInBrowser(page, env.baseUrl, env.owner.email);

  // Responsive viewport checks (375px, 800px, 1280px) with zero horizontal overflow
  for (const width of [375, 800, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(`${env.baseUrl}/voice`);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow).toBe(false);
  }

  // Select doc and start session
  await page.locator(`#voice-doc-list input[type="checkbox"][value="${docId}"]`).check();
  await page.click('#voice-start-btn');

  // Transitions to live panel + Listening state
  await expect(page.locator('#voice-live-panel')).toBeVisible();
  await expect(page.locator('#voice-character-container')).toBeVisible();
  await expect(page.locator('#voice-status-badge')).toHaveText('Listening');

  // Simulate thinking -> speaking states from agent attributes
  await page.evaluate(() => {
    window.__mockRoom.emit('participantAttributesChanged', { 'lk.agent.state': 'thinking' }, { identity: 'voxora-agent' });
  });
  await expect(page.locator('#voice-status-badge')).toHaveText('Thinking');

  await page.evaluate(() => {
    window.__mockRoom.emit('participantAttributesChanged', { 'lk.agent.state': 'speaking' }, { identity: 'voxora-agent' });
  });
  await expect(page.locator('#voice-status-badge')).toHaveText('Speaking');

  // Mute toggle updates aria-pressed="true"
  await page.click('#voice-mute-btn');
  await expect(page.locator('#voice-mute-btn')).toHaveAttribute('aria-pressed', 'true');

  // End session cleans up UI and returns to setup panel
  await page.click('#voice-end-btn');
  await expect(page.locator('#voice-setup-panel')).toBeVisible();
  await expect(page.locator('#voice-status-badge')).toHaveText('Ready');

  await ctx.close();
});
