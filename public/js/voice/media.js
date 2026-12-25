'use strict';

(function initVoiceMedia(global) {
  function classifyMediaError(err) {
    const name = err && err.name ? String(err.name) : '';
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      return {
        code: 'MIC_DENIED',
        message: 'Microphone permission was denied. Allow microphone access in your browser settings and retry.',
      };
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      return {
        code: 'MIC_MISSING',
        message: 'No microphone was found. Connect a microphone and retry.',
      };
    }
    if (name === 'NotReadableError' || name === 'TrackStartError') {
      return {
        code: 'MIC_BUSY',
        message: 'Your microphone is busy or used by another app. Close other apps and retry.',
      };
    }
    return {
      code: 'MIC_ERROR',
      message: 'Could not access the microphone. Check your device settings and retry.',
    };
  }

  async function requestMicrophoneStream(deviceId) {
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      return {
        ok: false,
        error: {
          code: 'MIC_UNSUPPORTED',
          message: 'This browser does not support microphone capture.',
        },
      };
    }

    const audioConstraints = {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    };
    if (deviceId) {
      audioConstraints.deviceId = { exact: deviceId };
    }

    const constraints = {
      audio: audioConstraints,
      video: false,
    };

    try {
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      return { ok: true, stream };
    } catch (err) {
      return { ok: false, error: classifyMediaError(err) };
    }
  }

  function stopStream(stream) {
    if (!stream || typeof stream.getTracks !== 'function') {
      return;
    }
    stream.getTracks().forEach((track) => {
      try {
        track.stop();
      } catch {
        // Ignore already-stopped track errors
      }
    });
  }

  async function listAudioInputs() {
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.enumerateDevices !== 'function') {
      return [];
    }
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      return devices.filter((d) => d.kind === 'audioinput');
    } catch {
      return [];
    }
  }

  global.DocuCallVoiceMedia = {
    classifyMediaError,
    requestMicrophoneStream,
    stopStream,
    listAudioInputs,
  };
})(window);
