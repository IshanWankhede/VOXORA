'use strict';

(function initVoiceUI() {
  function formatTime(totalSeconds) {
    const safe = Math.max(0, Math.floor(totalSeconds || 0));
    const mins = Math.floor(safe / 60);
    const secs = safe % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }

  function createVoiceUI() {
    const setupPanel = document.getElementById('voice-setup-panel');
    const livePanel = document.getElementById('voice-live-panel');
    const pageHeader = document.getElementById('voice-page-header');
    const statusBadge = document.getElementById('voice-status-badge');
    const stateLabel = document.getElementById('voice-state-label');
    const liveCaption = document.getElementById('voice-live-caption');
    const timerEl = document.getElementById('voice-timer');
    const liveTimerEl = document.getElementById('voice-live-timer');
    const errorBanner = document.getElementById('voice-error-banner');
    const retryBtn = document.getElementById('voice-retry-btn');
    const enableAudioBtn = document.getElementById('voice-enable-audio-btn');
    const rejoinBanner = document.getElementById('voice-rejoin-banner');
    const rejoinBtn = document.getElementById('voice-rejoin-btn');
    const rejoinEndBtn = document.getElementById('voice-rejoin-end-btn');
    const startBtn = document.getElementById('voice-start-btn');
    const muteBtn = document.getElementById('voice-mute-btn');
    const endBtn = document.getElementById('voice-end-btn');
    const transcriptToggle = document.getElementById('voice-transcript-toggle');
    const transcriptPanel = document.getElementById('voice-transcript-panel');
    const docSearch = document.getElementById('voice-doc-search');
    const docLoading = document.getElementById('voice-doc-loading');
    const docError = document.getElementById('voice-doc-error');
    const docList = document.getElementById('voice-doc-list');
    const docEmpty = document.getElementById('voice-doc-empty');
    const docChips = document.getElementById('voice-doc-chips');
    const languageSelect = document.getElementById('voice-language');
    const micSelect = document.getElementById('voice-microphone');
    const audioContainer = document.getElementById('voice-audio-container');
    const characterContainer = document.getElementById('voice-character-container');
    const previewContainer = document.getElementById('voice-preview-character');
    const waveformEl = document.getElementById('voice-waveform');
    const waveBars = waveformEl ? Array.from(waveformEl.querySelectorAll('.wave-bar')) : [];

    function setStatus(label, active = false, stateKey = '') {
      if (statusBadge) {
        statusBadge.textContent = label;
        statusBadge.classList.toggle('badge-active', Boolean(active));
        statusBadge.classList.toggle('badge-amber', stateKey === 'thinking' || stateKey === 'connecting' || stateKey === 'reconnecting');
      }
      if (stateLabel) {
        stateLabel.textContent = label;
      }
      if (livePanel && stateKey) {
        livePanel.setAttribute('data-state', stateKey);
      }
    }

    function setCaption(text) {
      if (liveCaption && typeof text === 'string' && text.trim()) {
        liveCaption.textContent = text.trim();
      }
    }

    function setTimer(seconds) {
      const formatted = formatTime(seconds);
      if (timerEl) {
        timerEl.textContent = formatted;
      }
      if (liveTimerEl) {
        liveTimerEl.textContent = formatted;
      }
    }

    function setError(message, showRetry = false) {
      if (!errorBanner) {
        return;
      }
      if (!message) {
        errorBanner.textContent = '';
        errorBanner.hidden = true;
        if (retryBtn) {
          retryBtn.hidden = true;
        }
        return;
      }
      errorBanner.textContent = message;
      errorBanner.hidden = false;
      if (retryBtn) {
        retryBtn.hidden = !showRetry;
      }
    }

    function showLive(isLive) {
      if (setupPanel) {
        setupPanel.hidden = isLive;
      }
      if (livePanel) {
        livePanel.hidden = !isLive;
      }
      if (pageHeader) {
        pageHeader.hidden = isLive;
      }
    }

    function renderDocChips(names) {
      if (!docChips) {
        return;
      }
      docChips.replaceChildren();
      (names || []).forEach((name) => {
        const chip = document.createElement('span');
        chip.className = 'badge badge-active';
        chip.textContent = name;
        docChips.appendChild(chip);
      });
    }

    function updateWaveform(bars, stateKey) {
      if (!waveBars.length) {
        return;
      }
      const center = (waveBars.length - 1) / 2;
      waveBars.forEach((bar, i) => {
        const dist = Math.abs(i - center) / Math.max(1, center);
        const envelope = 1 - dist * 0.42;
        const val = Array.isArray(bars) ? Number(bars[i] || 0) : 0;
        if (stateKey === 'thinking') {
          bar.style.height = '';
          return;
        }
        const minH = stateKey === 'speaking' ? 14 : 10;
        const maxH = stateKey === 'speaking' ? 62 : 42;
        const h = Math.round(minH + val * envelope * (maxH - minH));
        bar.style.height = `${h}px`;
      });
    }

    if (transcriptToggle && transcriptPanel) {
      transcriptToggle.addEventListener('click', () => {
        const willOpen = transcriptPanel.hidden;
        transcriptPanel.hidden = !willOpen;
        transcriptToggle.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
      });
    }

    return {
      setupPanel,
      livePanel,
      statusBadge,
      stateLabel,
      liveCaption,
      timerEl,
      errorBanner,
      retryBtn,
      enableAudioBtn,
      rejoinBanner,
      rejoinBtn,
      rejoinEndBtn,
      startBtn,
      muteBtn,
      endBtn,
      transcriptToggle,
      transcriptPanel,
      docSearch,
      docLoading,
      docError,
      docList,
      docEmpty,
      languageSelect,
      micSelect,
      audioContainer,
      characterContainer,
      previewContainer,
      waveBars,
      setStatus,
      setCaption,
      setTimer,
      setError,
      showLive,
      renderDocChips,
      updateWaveform,
    };
  }

  window.VOXORAVoiceUI = { createVoiceUI, formatTime };
})();
