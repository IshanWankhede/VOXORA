'use strict';

(function initVoiceVisualizer(global) {
  function createVisualizer({ orbEl, barFillEl }) {
    let rafId = null;
    let audioCtx = null;
    let analyser = null;
    let source = null;
    let dataArray = null;
    let mode = 'idle'; // idle | listening | thinking | speaking

    function setMode(nextMode) {
      mode = nextMode;
      if (orbEl) {
        orbEl.classList.remove('is-listening', 'is-speaking', 'is-thinking');
        if (mode === 'listening') {
          orbEl.classList.add('is-listening');
        } else if (mode === 'speaking') {
          orbEl.classList.add('is-speaking');
        } else if (mode === 'thinking') {
          orbEl.classList.add('is-thinking');
        }
      }
      if (barFillEl) {
        barFillEl.classList.toggle('is-speaking', mode === 'speaking');
        if (mode === 'idle' || mode === 'thinking') {
          barFillEl.style.width = '0%';
        }
      }
    }

    function stop() {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      if (source) {
        try {
          source.disconnect();
        } catch {
          // Ignore disconnect errors
        }
        source = null;
      }
      if (audioCtx) {
        try {
          audioCtx.close();
        } catch {
          // Ignore close errors
        }
        audioCtx = null;
      }
      analyser = null;
      dataArray = null;
      if (barFillEl) {
        barFillEl.style.width = '0%';
      }
    }

    function attachStream(mediaStream, nextMode) {
      stop();
      setMode(nextMode || 'listening');

      const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextCtor || !mediaStream) {
        return;
      }

      try {
        audioCtx = new AudioContextCtor();
        analyser = audioCtx.createAnalyser();
        analyser.fftSize = 256;
        source = audioCtx.createMediaStreamSource(mediaStream);
        source.connect(analyser);
        dataArray = new Uint8Array(analyser.frequencyBinCount);

        function tick() {
          if (!analyser || !dataArray) {
            return;
          }
          analyser.getByteTimeDomainData(dataArray);
          let sumSq = 0;
          for (let i = 0; i < dataArray.length; i += 1) {
            const v = (dataArray[i] - 128) / 128;
            sumSq += v * v;
          }
          const rms = Math.sqrt(sumSq / dataArray.length);
          const pct = Math.min(100, Math.round(rms * 260));
          if (barFillEl) {
            barFillEl.style.width = `${pct}%`;
          }
          rafId = window.requestAnimationFrame(tick);
        }

        rafId = window.requestAnimationFrame(tick);
      } catch {
        stop();
      }
    }

    return {
      setMode,
      attachStream,
      stop,
    };
  }

  global.DocuCallVoiceVisualizer = { createVisualizer };
})(window);
