'use strict';

const { env } = require('../config/env');
const { createLiveKitAdapter } = require('../adapters/livekit');
const AppError = require('../utils/AppError');

function createTokenService(options = {}) {
  const livekit = options.livekit || createLiveKitAdapter();
  const ttlSeconds = options.ttlSeconds || env.TOKEN_TTL_SECONDS;

  async function issueSessionToken({ session, includeDispatch = true }) {
    if (!livekit.isConfigured()) {
      throw new AppError('VOICE_UNAVAILABLE', 503, 'Voice service is currently unavailable');
    }

    const token = await livekit.mintUserToken({
      roomName: session.roomName,
      identity: session.participantIdentity,
      sessionId: session.sessionId,
      ttlSeconds,
      includeDispatch,
    });

    return {
      livekitUrl: livekit.url,
      token,
      expiresInSeconds: ttlSeconds,
    };
  }

  return {
    issueSessionToken,
    ttlSeconds,
  };
}

module.exports = { createTokenService };
