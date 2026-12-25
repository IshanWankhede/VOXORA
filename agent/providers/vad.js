'use strict';

const silero = require('@livekit/agents-plugin-silero');

async function loadVad(options = {}) {
  return silero.VAD.load({
    minSpeechDuration: options.minSpeechDuration ?? 50,
    minSilenceDuration: options.minSilenceDuration ?? 550,
    sampleRate: options.sampleRate || 16000,
    forceCPU: true,
  });
}

module.exports = { loadVad };
