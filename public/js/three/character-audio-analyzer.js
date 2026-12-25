'use strict';

(function initCharacterAudioAnalyzer() {
  /**
   * Real Web Audio API analyser for both LiveKit local microphone stream and remote AI audio stream.
   * Does not stop, clone-over, or mutate the underlying MediaStreamTracks needed by LiveKit.
   */
  function createAudioTrackAnalyzer(options = {}) {
    const fftSize = options.fftSize || 128;
    const smoothingTimeConstant =
      typeof options.smoothingTimeConstant === 'number' ? options.smoothingTimeConstant : 0.72;

    let audioCtx = null;
    let source = null;
    let analyser = null;
    let dataArray = null;
    let smoothedLevel = 0;

    function ensureContext() {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) {
        return null;
      }
      if (!audioCtx) {
        audioCtx = new Ctx();
      }
      if (audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
      }
      return audioCtx;
    }

    function disconnectSource() {
      if (source) {
        try {
          source.disconnect();
        } catch {
          // Ignore disconnect errors
        }
        source = null;
      }
      analyser = null;
      dataArray = null;
      smoothedLevel = 0;
    }

    function attachStream(stream) {
      disconnectSource();
      if (!stream || typeof stream.getAudioTracks !== 'function' || stream.getAudioTracks().length === 0) {
        return false;
      }
      const ctx = ensureContext();
      if (!ctx) {
        return false;
      }
      try {
        source = ctx.createMediaStreamSource(stream);
        analyser = ctx.createAnalyser();
        analyser.fftSize = fftSize;
        analyser.smoothingTimeConstant = smoothingTimeConstant;
        source.connect(analyser);
        dataArray = new Uint8Array(analyser.frequencyBinCount);
        return true;
      } catch {
        disconnectSource();
        return false;
      }
    }

    function sampleLevel(barCount = 7) {
      if (!analyser || !dataArray) {
        smoothedLevel += (0 - smoothedLevel) * 0.22;
        return {
          raw: 0,
          level: smoothedLevel,
          bars: new Array(barCount).fill(0),
        };
      }

      analyser.getByteFrequencyData(dataArray);

      // Focus on speech frequency range (lower-mid bins)
      const usableBins = Math.min(dataArray.length, Math.max(barCount, Math.floor(dataArray.length * 0.65)));
      let sum = 0;
      for (let i = 0; i < usableBins; i += 1) {
        sum += dataArray[i];
      }
      const avg = usableBins > 0 ? sum / usableBins : 0;
      const raw = Math.min(1, Math.max(0, (avg - 8) / 110));
      const lerp = raw > smoothedLevel ? 0.38 : 0.2;
      smoothedLevel += (raw - smoothedLevel) * lerp;

      const bars = new Array(barCount).fill(0);
      const step = Math.max(1, Math.floor(usableBins / barCount));
      for (let b = 0; b < barCount; b += 1) {
        let binSum = 0;
        let count = 0;
        const start = b * step;
        const end = Math.min(usableBins, start + step);
        for (let i = start; i < end; i += 1) {
          binSum += dataArray[i];
          count += 1;
        }
        const norm = count > 0 ? binSum / count / 255 : 0;
        bars[b] = Math.min(1, Math.max(0, (norm - 0.04) * 1.45));
      }

      return {
        raw,
        level: smoothedLevel,
        bars,
      };
    }

    function dispose() {
      disconnectSource();
      if (audioCtx && typeof audioCtx.close === 'function') {
        audioCtx.close().catch(() => {});
      }
      audioCtx = null;
    }

    return {
      attachStream,
      detach: disconnectSource,
      sampleLevel,
      dispose,
    };
  }

  window.DocuCallAudioAnalyzer = {
    createAudioTrackAnalyzer,
  };
})();
