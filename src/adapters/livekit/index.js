'use strict';

const {
  AccessToken,
  AgentDispatchClient,
  RoomServiceClient,
  TrackSource,
  WebhookReceiver,
} = require('livekit-server-sdk');
const { RoomAgentDispatch, RoomConfiguration } = require('@livekit/protocol');
const { env } = require('../../config/env');

function toHttpUrl(livekitUrl) {
  return String(livekitUrl || '')
    .replace(/^wss:\/\//i, 'https://')
    .replace(/^ws:\/\//i, 'http://');
}

function createLiveKitAdapter(options = {}) {
  const url = options.url || env.LIVEKIT_URL;
  const apiKey = options.apiKey || env.LIVEKIT_API_KEY;
  const apiSecret = options.apiSecret || env.LIVEKIT_API_SECRET;
  const agentName = options.agentName || env.AGENT_NAME;
  let roomClient = options.roomClient || null;
  let dispatchClient = options.dispatchClient || null;
  let webhookReceiver = options.webhookReceiver || null;

  function isConfigured() {
    return Boolean(url && apiKey && apiSecret);
  }

  function getRoomClient() {
    if (roomClient) {
      return roomClient;
    }
    if (!isConfigured()) {
      return null;
    }
    roomClient = new RoomServiceClient(toHttpUrl(url), apiKey, apiSecret);
    return roomClient;
  }

  function getDispatchClient() {
    if (dispatchClient) {
      return dispatchClient;
    }
    if (!isConfigured()) {
      return null;
    }
    dispatchClient = new AgentDispatchClient(toHttpUrl(url), apiKey, apiSecret);
    return dispatchClient;
  }

  function getWebhookReceiver() {
    if (webhookReceiver) {
      return webhookReceiver;
    }
    if (!apiKey || !apiSecret) {
      return null;
    }
    webhookReceiver = new WebhookReceiver(apiKey, apiSecret);
    return webhookReceiver;
  }

  async function mintUserToken({ roomName, identity, sessionId, ttlSeconds, includeDispatch = true }) {
    if (!isConfigured()) {
      throw new Error('LiveKit is not configured');
    }

    const at = new AccessToken(apiKey, apiSecret, {
      identity,
      ttl: ttlSeconds,
    });
    at.addGrant({
      roomJoin: true,
      room: roomName,
      canPublish: true,
      canPublishSources: [TrackSource.MICROPHONE],
      canSubscribe: true,
      canPublishData: false,
    });

    if (includeDispatch) {
      at.roomConfig = new RoomConfiguration({
        agents: [
          new RoomAgentDispatch({
            agentName,
            metadata: JSON.stringify({ sessionId }),
          }),
        ],
      });
    }

    return at.toJwt();
  }

  async function deleteRoom(roomName) {
    const client = getRoomClient();
    if (!client) {
      return;
    }
    try {
      await client.deleteRoom(roomName);
    } catch (err) {
      const msg = String((err && err.message) || '');
      const status = err && (err.status || err.code);
      if (status === 404 || /not[_\s-]?found|does not exist/i.test(msg)) {
        return;
      }
      throw err;
    }
  }

  async function ensureAgentDispatched({ roomName, sessionId }) {
    const rooms = getRoomClient();
    const dispatches = getDispatchClient();
    if (!rooms || !dispatches) {
      throw new Error('LiveKit is not configured');
    }

    let participants = [];
    try {
      participants = await rooms.listParticipants(roomName);
    } catch (err) {
      const message = String((err && err.message) || '');
      const status = err && (err.status || err.code);
      const code = String(status || '');
      if (status !== 404 && !/not[_\s-]?found|does not exist/i.test(`${code} ${message}`)) {
        throw err;
      }
    }

    if (participants.some((participant) => participant.agent || participant.kind === 4)) {
      return false;
    }

    await dispatches.createDispatch(roomName, agentName, {
      metadata: JSON.stringify({ sessionId }),
    });
    return true;
  }

  async function verifyWebhook(rawBody, authHeader) {
    const receiver = getWebhookReceiver();
    if (!receiver) {
      throw new Error('LiveKit webhook verifier is not configured');
    }
    return receiver.receive(rawBody, authHeader);
  }

  return {
    url,
    agentName,
    isConfigured,
    mintUserToken,
    ensureAgentDispatched,
    deleteRoom,
    verifyWebhook,
  };
}

module.exports = {
  createLiveKitAdapter,
  toHttpUrl,
};
