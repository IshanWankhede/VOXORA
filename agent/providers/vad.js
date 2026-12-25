'use strict';

const silero = require('@livekit/agents-plugin-silero');

const DEFAULT_VAD_OPTIONS = Object.freeze({
  minSpeechDuration: 150,
  minSilenceDuration: 550,
  prefixPaddingDuration: 300,
  activationThreshold: 0.65,
  sampleRate: 16000,
  forceCPU: true,
});

async function loadVad(options = {}) {
  return silero.VAD.load({
    minSpeechDuration: options.minSpeechDuration ?? DEFAULT_VAD_OPTIONS.minSpeechDuration,
    minSilenceDuration: options.minSilenceDuration ?? DEFAULT_VAD_OPTIONS.minSilenceDuration,
    prefixPaddingDuration:
      options.prefixPaddingDuration ?? DEFAULT_VAD_OPTIONS.prefixPaddingDuration,
    activationThreshold:
      options.activationThreshold ?? DEFAULT_VAD_OPTIONS.activationThreshold,
    sampleRate: options.sampleRate || DEFAULT_VAD_OPTIONS.sampleRate,
    forceCPU: true,
  });
}

module.exports = { loadVad, DEFAULT_VAD_OPTIONS };
