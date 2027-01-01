'use strict';

(function initVoiceSession() {
  const root = document.querySelector('[data-page="voice-assistant"]');
  if (!root || !window.VOXORAVoiceUI || !window.VOXORAVoiceMedia) {
    return;
  }

  const AGENT_JOIN_TIMEOUT_MS = 18000;
  const USER_SPEAKING_THRESHOLD = 0.09;
  const AI_SPEAKING_THRESHOLD = 0.03;
  const PLAYBACK_STALL_THRESHOLD = 0.005;
  const PLAYBACK_STALL_MS = 300;
  const IS_AUDIO_DIAG_ENABLED =
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1' ||
    window.location.search.includes('debugAudio=1');

  function logAudioDiag(label, data) {
    if (!IS_AUDIO_DIAG_ENABLED || typeof console === 'undefined') {
      return;
    }
    // eslint-disable-next-line no-console
    console.debug(`[VOXORA Audio] ${label}`, data);
  }

  const ui = window.VOXORAVoiceUI.createVoiceUI();
  const media = window.VOXORAVoiceMedia;
  const stateManager = window.VOXORACharacterStateManager
    ? window.VOXORACharacterStateManager.createCharacterStateManager('idle')
    : null;
  const aiAnalyzer = window.VOXORAAudioAnalyzer
    ? window.VOXORAAudioAnalyzer.createAudioTrackAnalyzer({ fftSize: 128, smoothingTimeConstant: 0.68 })
    : null;
  const micAnalyzer = window.VOXORAAudioAnalyzer
    ? window.VOXORAAudioAnalyzer.createAudioTrackAnalyzer({ fftSize: 128, smoothingTimeConstant: 0.72 })
    : null;

  let currentSessionId = root.getAttribute('data-open-session-id') || '';
  let room = null;
  let localProbeStream = null;
  let isMuted = false;
  let timerHandle = null;
  let agentJoinTimer = null;
  let statsTimer = null;
  let elapsedSeconds = 0;
  let ending = false;
  let remoteAgentState = '';
  let previewCharacter = null;
  let liveCharacter = null;
  let audioDiag = {
    connectStartedAt: 0,
    firstAudioAt: 0,
    stallCount: 0,
    stallTotalMs: 0,
    currentStallStart: 0,
    hasPlayedAudioInTurn: false,
  };

  function getCsrfToken() {
    const meta = document.querySelector('meta[name="csrf-token"]');
    return meta ? meta.getAttribute('content') || '' : '';
  }

  const ACTIVE_SESSION_STATES = new Set([
    'connecting',
    'listening',
    'user_speaking',
    'thinking',
    'speaking',
    'interrupted',
    'reconnecting',
  ]);

  function syncDockVisibility(state) {
    const isLivePanelOpen = Boolean(ui.livePanel && !ui.livePanel.hidden);
    if (isLivePanelOpen && ACTIVE_SESSION_STATES.has(state)) {
      document.body.setAttribute('data-voice-live', 'true');
    } else if (!isLivePanelOpen || state === 'idle' || state === 'ended' || state === 'error') {
      document.body.removeAttribute('data-voice-live');
    }
  }

  function applyState(nextState, customLabel) {
    if (stateManager) {
      stateManager.setState(nextState);
    }
    const label = customLabel || (stateManager ? stateManager.getLabel() : nextState);
    const active = nextState === 'listening' || nextState === 'user_speaking' || nextState === 'speaking';
    ui.setStatus(label, active, nextState);
    syncDockVisibility(nextState);
  }

  function onCharacterFrame() {
    const state = stateManager ? stateManager.getState() : 'idle';
    const aiSample = aiAnalyzer ? aiAnalyzer.sampleLevel(9) : { level: 0, bars: [] };
    const micSample = micAnalyzer ? micAnalyzer.sampleLevel(9) : { level: 0, bars: [] };

    const isAiPlayingAudio = aiSample.level > AI_SPEAKING_THRESHOLD;
    if (remoteAgentState === 'speaking') {
      if (isAiPlayingAudio) {
        if (!audioDiag.firstAudioAt && audioDiag.connectStartedAt) {
          audioDiag.firstAudioAt = performance.now();
          logAudioDiag('First playable audio', {
            ms: Math.round(audioDiag.firstAudioAt - audioDiag.connectStartedAt),
          });
        }
        if (audioDiag.currentStallStart > 0) {
          const stallMs = performance.now() - audioDiag.currentStallStart;
          if (stallMs >= PLAYBACK_STALL_MS) {
            audioDiag.stallCount += 1;
            audioDiag.stallTotalMs += stallMs;
          }
          audioDiag.currentStallStart = 0;
        }
        audioDiag.hasPlayedAudioInTurn = true;
      } else if (audioDiag.hasPlayedAudioInTurn && aiSample.level < PLAYBACK_STALL_THRESHOLD) {
        if (audioDiag.currentStallStart === 0) {
          audioDiag.currentStallStart = performance.now();
        }
      }
    } else {
      audioDiag.hasPlayedAudioInTurn = false;
      audioDiag.currentStallStart = 0;
    }

    if (liveCharacter) {
      // Gate AI mouth animation strictly on real audio playback level
      liveCharacter.setAiAudioLevel(isAiPlayingAudio ? aiSample.level : 0);
      liveCharacter.setUserAudioLevel(isMuted ? 0 : micSample.level);
    }

    // Drive real waveform bars from whichever stream is actively playing
    if (isAiPlayingAudio) {
      ui.updateWaveform(aiSample.bars, 'speaking');
    } else if (!isMuted && (state === 'user_speaking' || micSample.level > USER_SPEAKING_THRESHOLD)) {
      ui.updateWaveform(micSample.bars, 'user_speaking');
    } else if (state === 'thinking') {
      ui.updateWaveform([], 'thinking');
    } else {
      ui.updateWaveform([0.05, 0.08, 0.12, 0.16, 0.2, 0.16, 0.12, 0.08, 0.05], state);
    }

    // Real-time user speaking detection from mic level when listening
    if (room && !ending && !isMuted && remoteAgentState !== 'speaking' && remoteAgentState !== 'thinking') {
      if (micSample.level > USER_SPEAKING_THRESHOLD) {
        if (state !== 'user_speaking') {
          applyState('user_speaking', 'Listening to you');
        }
      } else if (state === 'user_speaking') {
        applyState('listening', 'Listening');
      }
    }
  }

  function mountPreviewCharacter() {
    if (!ui.previewContainer || !window.VOXORACharacter || previewCharacter) {
      return;
    }
    previewCharacter = window.VOXORACharacter.createScarfCharacterController({
      container: ui.previewContainer,
      stateManager,
      framing: 'preview',
    });
    if (previewCharacter) {
      previewCharacter.initialize().catch(() => {});
    }
  }

  function mountLiveCharacter() {
    if (!ui.characterContainer || !window.VOXORACharacter) {
      return;
    }
    if (previewCharacter) {
      previewCharacter.dispose();
      previewCharacter = null;
    }
    if (liveCharacter) {
      liveCharacter.resize();
      return;
    }
    liveCharacter = window.VOXORACharacter.createScarfCharacterController({
      container: ui.characterContainer,
      stateManager,
      onStateFrame: onCharacterFrame,
      framing: 'hero',
    });
    if (liveCharacter) {
      liveCharacter.initialize().catch(() => {});
    }
  }

  function unmountLiveCharacter() {
    if (liveCharacter) {
      liveCharacter.dispose();
      liveCharacter = null;
    }
  }

  if (window.VOXORACharacter) {
    mountPreviewCharacter();
  } else {
    window.addEventListener('VOXORA:character-ready', mountPreviewCharacter, { once: true });
  }

  function clearTimers() {
    if (timerHandle) {
      window.clearInterval(timerHandle);
      timerHandle = null;
    }
    if (agentJoinTimer) {
      window.clearTimeout(agentJoinTimer);
      agentJoinTimer = null;
    }
    if (statsTimer) {
      window.clearInterval(statsTimer);
      statsTimer = null;
    }
  }

  function startTimer() {
    if (timerHandle) {
      window.clearInterval(timerHandle);
    }
    elapsedSeconds = 0;
    ui.setTimer(0);
    timerHandle = window.setInterval(() => {
      elapsedSeconds += 1;
      ui.setTimer(elapsedSeconds);
    }, 1000);
  }

  function getSelectedDocumentIds() {
    if (!ui.docList) {
      return [];
    }
    return Array.from(ui.docList.querySelectorAll('input[type="checkbox"]:checked'))
      .map((el) => el.value)
      .slice(0, 5);
  }

  function getSelectedDocumentNames() {
    if (!ui.docList) {
      return [];
    }
    return Array.from(ui.docList.querySelectorAll('input[type="checkbox"]:checked')).map(
      (el) => el.getAttribute('data-doc-name') || 'Document'
    );
  }

  let docFetchInFlight = null;

  function syncStartButtonState() {
    if (!ui.startBtn) {
      return;
    }
    const emailVerified = ui.startBtn.getAttribute('data-email-verified') !== 'false';
    const hasSelection = getSelectedDocumentIds().length > 0;
    ui.startBtn.disabled = !emailVerified || !hasSelection;
  }

  function applyDocSearchFilter() {
    if (!ui.docSearch || !ui.docList) {
      return;
    }
    const q = ui.docSearch.value.trim().toLowerCase();
    ui.docList.querySelectorAll('.voice-doc-item').forEach((item) => {
      const name = (item.getAttribute('data-doc-name') || '').toLowerCase();
      item.hidden = Boolean(q && !name.includes(q));
    });
  }

  function renderReadyDocuments(items) {
    if (!ui.docList) {
      return;
    }
    const prevSelected = new Set(getSelectedDocumentIds());
    const readyItems = Array.isArray(items)
      ? items.filter((d) => d && d.id && d.status === 'ready')
      : [];

    ui.docList.replaceChildren();
    readyItems.forEach((doc) => {
      const label = document.createElement('label');
      label.className = 'voice-doc-item';
      label.setAttribute('data-doc-name', doc.name || 'Document');

      const main = document.createElement('span');
      main.className = 'voice-doc-item-main';

      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.value = String(doc.id);
      checkbox.setAttribute('data-doc-name', doc.name || 'Document');
      checkbox.checked = prevSelected.has(String(doc.id));

      const nameSpan = document.createElement('span');
      nameSpan.className = 'voice-doc-name';
      nameSpan.textContent = doc.name || 'Document';

      main.appendChild(checkbox);
      main.appendChild(nameSpan);

      const badge = document.createElement('span');
      badge.className = 'badge badge-active';
      badge.textContent = 'ready';

      label.appendChild(main);
      label.appendChild(badge);
      ui.docList.appendChild(label);
    });

    const hasDocs = readyItems.length > 0;
    ui.docList.hidden = !hasDocs;
    if (ui.docEmpty) {
      ui.docEmpty.hidden = hasDocs;
    }
    if (ui.docError) {
      ui.docError.hidden = true;
    }
    applyDocSearchFilter();
    syncStartButtonState();
  }

  async function refreshReadyDocuments() {
    if (!ui.docList) {
      return null;
    }
    if (docFetchInFlight) {
      return docFetchInFlight;
    }

    const hasRenderedItems = ui.docList.querySelectorAll('.voice-doc-item').length > 0;
    if (ui.docLoading && !hasRenderedItems) {
      ui.docLoading.hidden = false;
    }
    if (ui.docError) {
      ui.docError.hidden = true;
    }

    const authFetch =
      window.VOXORAAuth && typeof window.VOXORAAuth.fetch === 'function'
        ? window.VOXORAAuth.fetch.bind(window.VOXORAAuth)
        : window.fetch.bind(window);

    docFetchInFlight = (async () => {
      try {
        const res = await authFetch('/api/v1/documents?status=ready&limit=100', {
          credentials: 'same-origin',
        });
        if (!res.ok) {
          throw new Error(`HTTP_${res.status}`);
        }
        const payload = await res.json().catch(() => null);
        const items = payload && Array.isArray(payload.data) ? payload.data : [];
        renderReadyDocuments(items);
        return items;
      } catch {
        if (ui.docError) {
          ui.docError.hidden = false;
        }
        return null;
      } finally {
        if (ui.docLoading) {
          ui.docLoading.hidden = true;
        }
        docFetchInFlight = null;
      }
    })();

    return docFetchInFlight;
  }

  async function refreshMicDevices() {
    if (!ui.micSelect) {
      return;
    }
    const devices = await media.listAudioInputs();
    const prev = ui.micSelect.value;
    ui.micSelect.replaceChildren();
    if (devices.length === 0) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = 'Default microphone';
      ui.micSelect.appendChild(opt);
      return;
    }
    devices.forEach((d, idx) => {
      const opt = document.createElement('option');
      opt.value = d.deviceId;
      opt.textContent = d.label || `Microphone ${idx + 1}`;
      ui.micSelect.appendChild(opt);
    });
    if (prev && devices.some((d) => d.deviceId === prev)) {
      ui.micSelect.value = prev;
    }
  }

  function detachAgentAudio() {
    if (aiAnalyzer) {
      aiAnalyzer.detach();
    }
    if (!ui.audioContainer) {
      return;
    }
    ui.audioContainer.querySelectorAll('audio').forEach((el) => {
      try {
        el.pause();
        el.srcObject = null;
      } catch {
        // Ignore cleanup errors
      }
    });
    ui.audioContainer.replaceChildren();
  }

  async function disconnectRoomOnly() {
    clearTimers();
    remoteAgentState = '';
    if (micAnalyzer) {
      micAnalyzer.detach();
    }
    media.stopStream(localProbeStream);
    localProbeStream = null;
    detachAgentAudio();

    if (room) {
      const activeRoom = room;
      room = null;
      try {
        if (activeRoom.localParticipant && typeof activeRoom.localParticipant.setMicrophoneEnabled === 'function') {
          await activeRoom.localParticipant.setMicrophoneEnabled(false).catch(() => {});
        }
        if (activeRoom.localParticipant && activeRoom.localParticipant.trackPublications) {
          activeRoom.localParticipant.trackPublications.forEach((pub) => {
            if (pub.track && typeof pub.track.stop === 'function') {
              pub.track.stop();
            }
          });
        }
        await activeRoom.disconnect();
      } catch {
        // Ignore disconnect errors during teardown
      }
    }
  }

  async function endSession(notifyServer) {
    if (ending) {
      return;
    }
    ending = true;
    applyState('ended', 'Ending');
    const sid = currentSessionId;
    await disconnectRoomOnly();

    if (notifyServer && sid) {
      await fetch(`/api/v1/sessions/${encodeURIComponent(sid)}/end`, {
        method: 'POST',
        headers: {
          'X-CSRF-Token': getCsrfToken(),
        },
      }).catch(() => {});
    }

    currentSessionId = '';
    if (ui.rejoinBanner) {
      ui.rejoinBanner.hidden = true;
    }
    if (ui.enableAudioBtn) {
      ui.enableAudioBtn.hidden = true;
    }
    isMuted = false;
    if (ui.muteBtn) {
      ui.muteBtn.setAttribute('aria-pressed', 'false');
      ui.muteBtn.textContent = 'Mute';
      ui.muteBtn.disabled = false;
    }
    unmountLiveCharacter();
    document.body.removeAttribute('data-voice-live');
    ui.showLive(false);
    ui.setCaption('Session ended. Start a new conversation whenever you are ready.');
    applyState('idle', 'Ready');
    ui.setTimer(0);
    mountPreviewCharacter();
    ending = false;
  }

  function handleAgentState(agentState) {
    remoteAgentState = agentState || '';
    if (agentState === 'speaking') {
      applyState('speaking', 'Speaking');
    } else if (agentState === 'thinking') {
      applyState('thinking', 'Thinking');
    } else if (agentState === 'listening') {
      applyState('listening', 'Listening');
    }
  }

  function hasAgentParticipant(activeRoom) {
    return Boolean(activeRoom && activeRoom.remoteParticipants && activeRoom.remoteParticipants.size > 0);
  }

  async function connectToLiveKit({ livekitUrl, token, docNames }) {
    const LK = window.LivekitClient;
    if (!LK || !LK.Room) {
      throw new Error('LiveKit client library is not available');
    }

    const RoomEvent = LK.RoomEvent;
    const Track = LK.Track;
    const activeRoom = new LK.Room();
    room = activeRoom;

    activeRoom.on(RoomEvent.TrackSubscribed, (track) => {
      if (track.kind !== Track.Kind.Audio || !ui.audioContainer) {
        return;
      }
      if (track.sid) {
        ui.audioContainer
          .querySelectorAll(`audio[data-track-sid="${CSS.escape(track.sid)}"]`)
          .forEach((existing) => {
            try {
              existing.pause();
              existing.srcObject = null;
              existing.remove();
            } catch {
              // Ignore cleanup errors
            }
          });
      }
      const el = track.attach();
      el.autoplay = true;
      el.playsInline = true;
      if (track.sid) {
        el.setAttribute('data-track-sid', track.sid);
      }
      ui.audioContainer.appendChild(el);

      if (aiAnalyzer && track.mediaStream) {
        aiAnalyzer.attachStream(track.mediaStream);
      } else if (aiAnalyzer && track.mediaStreamTrack) {
        aiAnalyzer.attachStream(new MediaStream([track.mediaStreamTrack]));
      }

      if (agentJoinTimer) {
        window.clearTimeout(agentJoinTimer);
        agentJoinTimer = null;
      }
    });

    activeRoom.on(RoomEvent.TrackUnsubscribed, (track) => {
      if (track.kind === Track.Kind.Audio && aiAnalyzer) {
        aiAnalyzer.detach();
      }
      try {
        track.detach().forEach((el) => el.remove());
      } catch {
        // Ignore detach errors
      }
    });

    activeRoom.on(RoomEvent.ParticipantConnected, () => {
      if (agentJoinTimer) {
        window.clearTimeout(agentJoinTimer);
        agentJoinTimer = null;
      }
      applyState('listening', 'Connected');
    });

    activeRoom.on(RoomEvent.ParticipantAttributesChanged, (changed) => {
      if (changed && changed['lk.agent.state']) {
        handleAgentState(changed['lk.agent.state']);
      }
    });

    activeRoom.on(RoomEvent.DataReceived, (payload, _participant, _kind, topic) => {
      if (topic !== 'voxora:voice_state') {
        return;
      }
      try {
        const msg = JSON.parse(new TextDecoder().decode(payload));
        if (msg && msg.state === 'interrupted') {
          remoteAgentState = 'listening';
          if (liveCharacter) {
            liveCharacter.setAiAudioLevel(0);
          }
          applyState('interrupted', 'Interrupted');
        } else if (msg && msg.state === 'false_interruption_resumed' && msg.resumed) {
          remoteAgentState = 'speaking';
          applyState('speaking', 'Speaking');
        }
      } catch {
        // Ignore malformed data packets
      }
    });

    if (RoomEvent.ConnectionQualityChanged) {
      activeRoom.on(RoomEvent.ConnectionQualityChanged, (quality, participant) => {
        if (participant && participant.isLocal) {
          logAudioDiag('Connection quality', { quality });
        }
      });
    }

    activeRoom.on(RoomEvent.AudioPlaybackStatusChanged, () => {
      if (ui.enableAudioBtn) {
        ui.enableAudioBtn.hidden = Boolean(activeRoom.canPlaybackAudio);
      }
    });

    activeRoom.on(RoomEvent.Reconnecting, () => {
      applyState('reconnecting', 'Reconnecting');
      if (ui.muteBtn) {
        ui.muteBtn.disabled = true;
      }
    });

    activeRoom.on(RoomEvent.Reconnected, () => {
      applyState('listening', 'Connected');
      if (ui.muteBtn) {
        ui.muteBtn.disabled = false;
      }
    });

    activeRoom.on(RoomEvent.Disconnected, () => {
      if (!ending) {
        applyState('error', 'Disconnected');
        ui.setError('Connection to the voice room was lost. You can start a new session.', false);
      }
    });

    if (typeof activeRoom.registerTextStreamHandler === 'function') {
      activeRoom.registerTextStreamHandler('lk.transcription', async (reader, participantInfo) => {
        if (window.VOXORAVoiceTranscript) {
          await window.VOXORAVoiceTranscript.handleStream(reader, participantInfo);
        }
      });
    }

    audioDiag = {
      connectStartedAt: performance.now(),
      firstAudioAt: 0,
      stallCount: 0,
      stallTotalMs: 0,
      currentStallStart: 0,
      hasPlayedAudioInTurn: false,
    };

    await activeRoom.connect(livekitUrl, token);

    if (ui.enableAudioBtn && !activeRoom.canPlaybackAudio) {
      ui.enableAudioBtn.hidden = false;
    }

    // Stop probe stream before LiveKit opens the managed mic track to avoid duplicate mic capture
    media.stopStream(localProbeStream);
    localProbeStream = null;

    const selectedMic = ui.micSelect ? ui.micSelect.value : '';
    const captureOpts = {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    };
    if (selectedMic) {
      captureOpts.deviceId = selectedMic;
    }
    await activeRoom.localParticipant.setMicrophoneEnabled(true, captureOpts);

    if (micAnalyzer && typeof activeRoom.localParticipant.getTrackPublication === 'function') {
      const micPub = activeRoom.localParticipant.getTrackPublication(Track.Source.Microphone);
      const mediaTrack = micPub && micPub.track && micPub.track.mediaStreamTrack;
      if (mediaTrack) {
        micAnalyzer.attachStream(new MediaStream([mediaTrack]));
      }
    }

    if (IS_AUDIO_DIAG_ENABLED) {
      statsTimer = window.setInterval(async () => {
        if (!room || !room.engine || !room.engine.pcManager || !room.engine.pcManager.subscriber) {
          return;
        }
        try {
          const pc = room.engine.pcManager.subscriber.pc;
          if (!pc || typeof pc.getStats !== 'function') {
            return;
          }
          const report = await pc.getStats();
          report.forEach((stat) => {
            if (stat.type === 'inbound-rtp' && stat.kind === 'audio') {
              logAudioDiag('WebRTC stats', {
                jitterMs: typeof stat.jitter === 'number' ? Math.round(stat.jitter * 1000) : undefined,
                packetsLost: stat.packetsLost,
                stallCount: audioDiag.stallCount,
                stallTotalMs: Math.round(audioDiag.stallTotalMs),
              });
            }
          });
        } catch {
          // Ignore stats errors
        }
      }, 10000);
    }

    ui.renderDocChips(docNames);
    if (window.VOXORAVoiceTranscript) {
      window.VOXORAVoiceTranscript.clear();
    }
    ui.showLive(true);
    document.body.setAttribute('data-voice-live', 'true');
    mountLiveCharacter();
    ui.setCaption('Waiting for the AI assistant to join…');
    applyState('connecting', 'Waiting for agent');
    startTimer();

    if (!hasAgentParticipant(activeRoom)) {
      agentJoinTimer = window.setTimeout(() => {
        if (!hasAgentParticipant(activeRoom)) {
          ui.setError('The AI assistant did not join in time. End and try again.', true);
          applyState('error', 'Agent timeout');
          endSession(true).catch(() => {});
        }
      }, AGENT_JOIN_TIMEOUT_MS);
    }
  }

  async function startNewSession() {
    ui.setError('', false);
    const documentIds = getSelectedDocumentIds();
    if (documentIds.length === 0) {
      ui.setError('Select at least one ready document to start a voice session.', false);
      return;
    }

    applyState('connecting', 'Requesting microphone');
    if (ui.startBtn) {
      ui.startBtn.disabled = true;
    }

    const micResult = await media.requestMicrophoneStream(ui.micSelect ? ui.micSelect.value : '');
    if (!micResult.ok) {
      ui.setError(micResult.error.message, true);
      applyState('error', 'Microphone error');
      if (ui.startBtn) {
        ui.startBtn.disabled = false;
      }
      return;
    }

    localProbeStream = micResult.stream;
    await refreshMicDevices();

    applyState('connecting', 'Connecting');
    try {
      const language = ui.languageSelect ? ui.languageSelect.value : 'auto';
      const res = await fetch('/api/v1/sessions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': getCsrfToken(),
        },
        body: JSON.stringify({ documentIds, language }),
      });
      const payload = await res.json().catch(() => ({}));

      if (res.status === 409 && payload.error && payload.error.code === 'SESSION_ALREADY_OPEN') {
        media.stopStream(localProbeStream);
        localProbeStream = null;
        const openId =
          payload.error.details && payload.error.details[0] && payload.error.details[0].sessionId;
        if (openId) {
          currentSessionId = openId;
          if (ui.rejoinBanner) {
            ui.rejoinBanner.hidden = false;
          }
        }
        ui.setError('A voice session is already open. Rejoin or end it first.', false);
        applyState('idle', 'Ready');
        return;
      }

      if (!res.ok || !payload.data || !payload.data.token) {
        media.stopStream(localProbeStream);
        localProbeStream = null;
        ui.setError(
          (payload.error && payload.error.message) || 'Could not start voice session.',
          true
        );
        applyState('error', 'Ready');
        return;
      }

      currentSessionId = payload.data.sessionId;
      await connectToLiveKit({
        livekitUrl: payload.data.livekitUrl,
        token: payload.data.token,
        docNames: getSelectedDocumentNames(),
      });
    } catch {
      await disconnectRoomOnly();
      ui.setError('Could not connect to the voice server. Check your network and try again.', true);
      applyState('error', 'Connection error');
    } finally {
      if (ui.startBtn) {
        ui.startBtn.disabled = false;
      }
    }
  }

  async function rejoinOpenSession() {
    if (!currentSessionId) {
      return;
    }
    ui.setError('', false);
    applyState('connecting', 'Requesting microphone');

    const micResult = await media.requestMicrophoneStream(ui.micSelect ? ui.micSelect.value : '');
    if (!micResult.ok) {
      ui.setError(micResult.error.message, true);
      applyState('error', 'Microphone error');
      return;
    }
    localProbeStream = micResult.stream;

    try {
      const res = await fetch(`/api/v1/sessions/${encodeURIComponent(currentSessionId)}/token`, {
        method: 'POST',
        headers: {
          'X-CSRF-Token': getCsrfToken(),
        },
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok || !payload.data || !payload.data.token) {
        await disconnectRoomOnly();
        ui.setError(
          (payload.error && payload.error.message) || 'Unable to rejoin the session.',
          false
        );
        applyState('idle', 'Ready');
        return;
      }
      if (ui.rejoinBanner) {
        ui.rejoinBanner.hidden = true;
      }
      await connectToLiveKit({
        livekitUrl: payload.data.livekitUrl,
        token: payload.data.token,
        docNames: [],
      });
    } catch {
      await disconnectRoomOnly();
      ui.setError('Network error while rejoining session.', true);
      applyState('error', 'Connection error');
    }
  }

  if (ui.docSearch && ui.docList) {
    ui.docSearch.addEventListener('input', applyDocSearchFilter);
  }

  if (ui.docList) {
    ui.docList.addEventListener('change', (event) => {
      if (event && event.target && event.target.type === 'checkbox') {
        syncStartButtonState();
      }
    });
  }

  syncStartButtonState();
  refreshReadyDocuments().catch(() => {});

  window.addEventListener('pageshow', () => {
    refreshReadyDocuments().catch(() => {});
  });

  if (ui.startBtn) {
    ui.startBtn.addEventListener('click', () => {
      startNewSession().catch(() => {});
    });
  }

  if (ui.retryBtn) {
    ui.retryBtn.addEventListener('click', () => {
      startNewSession().catch(() => {});
    });
  }

  if (ui.rejoinBtn) {
    ui.rejoinBtn.addEventListener('click', () => {
      rejoinOpenSession().catch(() => {});
    });
  }

  if (ui.rejoinEndBtn) {
    ui.rejoinEndBtn.addEventListener('click', () => {
      endSession(true).catch(() => {});
    });
  }

  if (ui.enableAudioBtn) {
    ui.enableAudioBtn.addEventListener('click', async () => {
      if (room && typeof room.startAudio === 'function') {
        await room.startAudio().catch(() => {});
        if (room.canPlaybackAudio) {
          ui.enableAudioBtn.hidden = true;
        }
      }
    });
  }

  if (ui.muteBtn) {
    ui.muteBtn.addEventListener('click', async () => {
      if (!room || !room.localParticipant) {
        return;
      }
      isMuted = !isMuted;
      await room.localParticipant.setMicrophoneEnabled(!isMuted).catch(() => {});
      ui.muteBtn.setAttribute('aria-pressed', isMuted ? 'true' : 'false');
      const labelSpan = ui.muteBtn.querySelector('span');
      if (labelSpan) {
        labelSpan.textContent = isMuted ? 'Unmute' : 'Mute';
      } else {
        ui.muteBtn.textContent = isMuted ? 'Unmute' : 'Mute';
      }
      applyState(isMuted ? 'listening' : 'listening', isMuted ? 'Muted' : 'Listening');
    });
  }

  if (ui.endBtn) {
    ui.endBtn.addEventListener('click', () => {
      endSession(true).catch(() => {});
    });
  }

  window.addEventListener('pagehide', () => {
    disconnectRoomOnly().catch(() => {});
    unmountLiveCharacter();
    if (previewCharacter) {
      previewCharacter.dispose();
      previewCharacter = null;
    }
    if (aiAnalyzer) {
      aiAnalyzer.dispose();
    }
    if (micAnalyzer) {
      micAnalyzer.dispose();
    }
  });
})();
