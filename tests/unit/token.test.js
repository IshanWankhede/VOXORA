'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createLiveKitAdapter } = require('../../src/adapters/livekit');

function decodeJwtPayload(jwt) {
  const parts = String(jwt || '').split('.');
  assert.equal(parts.length, 3, 'Token must be a valid 3-part JWT');
  return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
}

test('mintUserToken encodes exact room grants, TTL, and dispatch metadata {sessionId} only', async () => {
  const livekit = createLiveKitAdapter({
    url: 'wss://livekit.example.com',
    apiKey: 'APIKEYTEST123456',
    apiSecret: 'APISECRETTEST123456789012345678901234567890',
    agentName: 'docucall-agent',
  });

  const sessionId = '11111111-2222-3333-4444-555555555555';
  const roomName = `vs_${sessionId}`;
  const identity = `u_admin1_${sessionId}`;
  const ttlSeconds = 600;

  const token = await livekit.mintUserToken({
    roomName,
    identity,
    sessionId,
    ttlSeconds,
    includeDispatch: true,
  });

  const payload = decodeJwtPayload(token);
  assert.equal(payload.sub, identity);
  assert.equal(payload.exp - payload.nbf, ttlSeconds);
  assert.equal(payload.video.room, roomName);
  assert.equal(payload.video.roomJoin, true);
  assert.equal(payload.video.canPublish, true);
  assert.equal(payload.video.canSubscribe, true);
  assert.equal(payload.video.canPublishData, false);
  assert.deepEqual(payload.video.canPublishSources, ['microphone']);

  assert.ok(payload.roomConfig);
  assert.ok(Array.isArray(payload.roomConfig.agents));
  assert.equal(payload.roomConfig.agents.length, 1);
  assert.equal(payload.roomConfig.agents[0].agentName, 'docucall-agent');
  assert.deepEqual(JSON.parse(payload.roomConfig.agents[0].metadata), { sessionId });
});

test('ensureAgentDispatched only dispatches when no agent participant is in the room', async () => {
  const dispatched = [];
  let participants = [];
  const livekit = createLiveKitAdapter({
    url: 'wss://livekit.example.com',
    apiKey: 'APIKEYTEST123456',
    apiSecret: 'APISECRETTEST123456789012345678901234567890',
    agentName: 'docucall-agent',
    roomClient: {
      async listParticipants() {
        return participants;
      },
    },
    dispatchClient: {
      async createDispatch(roomName, agentName, options) {
        dispatched.push({ roomName, agentName, options });
      },
    },
  });

  assert.equal(
    await livekit.ensureAgentDispatched({ roomName: 'vs_session', sessionId: 'session' }),
    true
  );
  assert.equal(dispatched.length, 1);
  assert.deepEqual(JSON.parse(dispatched[0].options.metadata), { sessionId: 'session' });

  participants = [{ kind: 4 }];
  assert.equal(
    await livekit.ensureAgentDispatched({ roomName: 'vs_session', sessionId: 'session' }),
    false
  );
  assert.equal(dispatched.length, 1);
});
