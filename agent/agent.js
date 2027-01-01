'use strict';

const crypto = require('node:crypto');
const { defineAgent, AutoSubscribe, voice, log: lkLog } = require('@livekit/agents');
const { env } = require('../src/config/env');
const { createWebClient } = require('./webClient');
const { createStt } = require('./providers/stt');
const { createTts } = require('./providers/tts');
const { createLlm } = require('./providers/llm');
const { loadVad } = require('./providers/vad');
const { createTurnController } = require('./turnHandlers');
const { createEndSessionTool } = require('./tools/endSession');
const { createSearchDocumentsTool } = require('./tools/searchDocuments');
const { buildSystemPrompt } = require('../shared/prompts/system');
const logger = require('../src/utils/logger');

function getAgentLogger() {
  try {
    return lkLog();
  } catch {
    return logger;
  }
}

function parseSessionId(metadata) {
  try {
    const parsed = JSON.parse(String(metadata || '{}'));
    return typeof parsed.sessionId === 'string' && parsed.sessionId.length > 0
      ? parsed.sessionId
      : null;
  } catch {
    return null;
  }
}

const DEFAULT_TURN_HANDLING = Object.freeze({
  interruption: Object.freeze({
    enabled: true,
    minDuration: 600,
    minWords: 1,
    falseInterruptionTimeout: 1500,
    resumeFalseInterruption: true,
    backchannelBoundary: [1000, 1000],
  }),
  endpointing: Object.freeze({
    mode: 'fixed',
    minDelay: 500,
    maxDelay: 3000,
  }),
  preemptiveGeneration: Object.freeze({
    enabled: true,
    preemptiveTts: false,
  }),
});

module.exports = defineAgent({
  async prewarm(proc) {
    if (env.STT_PROVIDER === 'sarvam' || env.TTS_PROVIDER === 'sarvam') {
      proc.userData.vad = await loadVad();
    }
  },

  async entry(ctx) {
    const agentLogger = getAgentLogger();
    const jobId = ctx.job ? ctx.job.id : 'unknown';
    const roomName =
      (ctx.room && ctx.room.name) ||
      (ctx.job && ctx.job.room && ctx.job.room.name) ||
      'unknown';
    const sessionId = parseSessionId(ctx.job ? ctx.job.metadata : '');
    let tickTimer = null;
    let messageSeq = 0;
    const pendingMessages = [];
    let flushing = false;

    agentLogger.info({ jobId, roomName, sessionId }, 'Agent job received');

    async function flushMessages(retries = 3) {
      if (flushing || pendingMessages.length === 0) {
        return;
      }
      flushing = true;
      const batch = pendingMessages.splice(0, 50);
      try {
        for (let attempt = 0; attempt < retries; attempt += 1) {
          try {
            await webClient.request(
              'POST',
              `/internal/v1/sessions/${encodeURIComponent(sessionId)}/messages`,
              { messages: batch }
            );
            return;
          } catch {
            if (attempt < retries - 1) {
              await new Promise((r) => setTimeout(r, 200 * (attempt + 1)));
            }
          }
        }
        agentLogger.warn({ jobId, roomName, sessionId, count: batch.length }, 'Failed to flush message batch');
      } finally {
        flushing = false;
      }
    }

    ctx.addShutdownCallback(async () => {
      if (tickTimer) {
        clearInterval(tickTimer);
        tickTimer = null;
      }
      await flushMessages(3);
      agentLogger.info({ jobId, roomName, sessionId }, 'Agent job shutting down cleanly');
    });

    if (!sessionId || !env.INTERNAL_API_TOKEN) {
      agentLogger.warn({ jobId, roomName }, 'Missing sessionId metadata or internal token; leaving');
      ctx.shutdown('invalid_metadata');
      return;
    }

    const webClient = createWebClient({
      baseUrl: env.WEB_INTERNAL_URL,
      token: env.INTERNAL_API_TOKEN,
    });

    const claimStartMs = Date.now();
    let sessionContext;
    try {
      const ctxRes = await webClient.request(
        'GET',
        `/internal/v1/sessions/${encodeURIComponent(sessionId)}`
      );
      sessionContext = ctxRes.data;
      if (!sessionContext || sessionContext.roomName !== roomName) {
        agentLogger.warn({ jobId, roomName, sessionId }, 'Room name mismatch with session context; leaving');
        ctx.shutdown('room_mismatch');
        return;
      }
    } catch (err) {
      agentLogger.error(
        {
          jobId,
          roomName,
          sessionId,
          err: { name: err && err.name, code: err && err.code, message: err && err.message },
        },
        'Failed to verify session context; leaving'
      );
      ctx.shutdown('claim_failed');
      return;
    }

    const claimAndConnectPromise = Promise.all([
      webClient.request(
        'POST',
        `/internal/v1/sessions/${encodeURIComponent(sessionId)}/agent-joined`,
        { jobId, roomName }
      ),
      ctx.connect(undefined, AutoSubscribe.AUDIO_ONLY),
    ]);

    const sttInstance = createStt({ language: sessionContext.language });
    const ttsInstance = createTts({ language: sessionContext.language });
    const llmInstance = createLlm();
    const vadInstance =
      (ctx.proc && ctx.proc.userData && ctx.proc.userData.vad) ||
      (env.STT_PROVIDER === 'sarvam' ? await loadVad() : undefined);

    const session = new voice.AgentSession({
      vad: vadInstance,
      stt: sttInstance,
      llm: llmInstance,
      tts: ttsInstance,
      turnHandling: DEFAULT_TURN_HANDLING,
    });

    const isDevDiagnostics = env.NODE_ENV !== 'production';
    const diagMetrics = {
      speechDetections: 0,
      acceptedInterruptions: 0,
      falseInterruptions: 0,
      lastUserSpeechAt: 0,
      lastUserSpeechEndAt: 0,
      turnId: null,
      turnResponseReported: false,
      telemetrySeq: 0,
    };

    function emitTurnTelemetry(stage, payload = {}) {
      const turnId = diagMetrics.turnId || 'session';
      diagMetrics.telemetrySeq += 1;
      const seq = diagMetrics.telemetrySeq;
      const data = {
        turnId,
        conversationId: sessionId,
        stage,
      };
      for (const [k, v] of Object.entries(payload)) {
        if (v !== undefined && v !== null) {
          data[k] = v;
        }
      }
      webClient
        .request('POST', `/internal/v1/sessions/${encodeURIComponent(sessionId)}/events`, {
          eventId: `${sessionId}:telemetry:${turnId}:${stage}:${seq}`,
          type: 'turn_telemetry',
          occurredAt: new Date().toISOString(),
          data,
        })
        .catch(() => {});
    }

    function publishVoiceState(state, extra = {}) {
      if (!ctx.room || !ctx.room.localParticipant) {
        return;
      }
      try {
        const payload = Buffer.from(
          JSON.stringify({ type: 'voxora:voice_state', state, ...extra }),
          'utf8'
        );
        ctx.room.localParticipant
          .publishData(payload, { reliable: true, topic: 'voxora:voice_state' })
          .catch(() => {});
      } catch {
        // Ignore data-channel publish errors during teardown
      }
    }

    let lastSources = [];
    let activeAgent = null;
    const controller = createTurnController({
      sessionId,
      sessionContext,
      tts: ttsInstance,
      webClient,
      defaultLanguage: env.DEFAULT_LANGUAGE,
      extraInstructionsFn: buildSystemPrompt,
      onLanguageChanged: async () => {
        if (activeAgent && typeof activeAgent.updateInstructions === 'function') {
          await activeAgent.updateInstructions(controller.getInstructions());
        }
      },
      onSpeak: async (text) => {
        if (typeof session.say === 'function') {
          await session.say(text);
        }
      },
      onStopSpeaking: async () => {
        if (typeof session.interrupt === 'function') {
          await session.interrupt();
        }
      },
      onShutdown: async (reason) => {
        ctx.shutdown(reason || 'ended');
      },
    });

    let firstAudioReported = false;
    const sessionStartMs = Date.now();

    session.on(voice.AgentSessionEventTypes.UserStateChanged, (ev) => {
      if (!ev) {
        return;
      }
      if (ev.newState === 'speaking') {
        diagMetrics.speechDetections += 1;
        diagMetrics.lastUserSpeechAt = Date.now();
        diagMetrics.turnId = crypto.randomUUID().slice(0, 8);
        diagMetrics.turnResponseReported = false;
      } else if (ev.newState === 'listening' && ev.oldState === 'speaking') {
        diagMetrics.lastUserSpeechEndAt = Date.now();
        emitTurnTelemetry('speech_end', {
          durationMs:
            diagMetrics.lastUserSpeechAt > 0
              ? diagMetrics.lastUserSpeechEndAt - diagMetrics.lastUserSpeechAt
              : undefined,
        });
      }
    });

    session.on(voice.AgentSessionEventTypes.AgentFalseInterruption, (ev) => {
      diagMetrics.falseInterruptions += 1;
      publishVoiceState('false_interruption_resumed', { resumed: Boolean(ev && ev.resumed) });
      if (isDevDiagnostics) {
        logger.debug(
          {
            jobId,
            sessionId,
            resumed: Boolean(ev && ev.resumed),
            falseInterruptions: diagMetrics.falseInterruptions,
          },
          'Voice diagnostics: false interruption handled'
        );
      }
    });

    session.on(voice.AgentSessionEventTypes.MetricsCollected, (ev) => {
      if (!ev || !ev.metrics) {
        return;
      }
      const m = ev.metrics;
      const ttftMs = typeof m.ttftMs === 'number' ? Math.round(m.ttftMs) : undefined;
      const ttfbMs = typeof m.ttfbMs === 'number' ? Math.round(m.ttfbMs) : undefined;
      const durationMs = typeof m.durationMs === 'number' ? Math.round(m.durationMs) : undefined;
      const endOfUtteranceDelayMs =
        typeof m.endOfUtteranceDelayMs === 'number'
          ? Math.round(m.endOfUtteranceDelayMs)
          : undefined;
      const transcriptionDelayMs =
        typeof m.transcriptionDelayMs === 'number'
          ? Math.round(m.transcriptionDelayMs)
          : undefined;
      const audioDurationMs =
        typeof m.audioDurationMs === 'number' ? Math.round(m.audioDurationMs) : undefined;

      agentLogger.info(
        {
          jobId,
          sessionId,
          turnId: diagMetrics.turnId,
          metricType: m.type,
          ttftMs,
          ttfbMs,
          durationMs,
          endOfUtteranceDelayMs,
          transcriptionDelayMs,
          audioDurationMs,
        },
        'Voice pipeline metrics'
      );

      if (m.type === 'stt_metrics') {
        emitTurnTelemetry('stt_final', { durationMs, audioDurationMs });
      } else if (m.type === 'eou_metrics') {
        emitTurnTelemetry('eou', { endOfUtteranceDelayMs, transcriptionDelayMs });
      } else if (m.type === 'llm_metrics') {
        emitTurnTelemetry('llm', { ttftMs, durationMs });
      } else if (m.type === 'tts_metrics') {
        emitTurnTelemetry('tts', { ttfbMs, durationMs, audioDurationMs });
      }
    });

    session.on(voice.AgentSessionEventTypes.AgentStateChanged, (ev) => {
      if (ev && ev.newState === 'speaking') {
        if (
          diagMetrics.lastUserSpeechEndAt > 0 &&
          !diagMetrics.turnResponseReported
        ) {
          diagMetrics.turnResponseReported = true;
          const speechEndToSpeakingMs = Date.now() - diagMetrics.lastUserSpeechEndAt;
          agentLogger.info(
            {
              jobId,
              sessionId,
              turnId: diagMetrics.turnId,
              speechEndToSpeakingMs,
            },
            'Turn speech-end-to-speaking latency'
          );
          emitTurnTelemetry('first_audio_speaking', { speechEndToSpeakingMs });
        }
        if (!firstAudioReported) {
          firstAudioReported = true;
          const ms = Date.now() - sessionStartMs;
          webClient
            .request('POST', `/internal/v1/sessions/${encodeURIComponent(sessionId)}/events`, {
              eventId: `${sessionId}:first_audio:${crypto.randomUUID()}`,
              type: 'first_audio',
              data: {
                ms,
                sttModel: sttInstance.model,
                ttsModel: ttsInstance.model,
                llmModel: llmInstance.model,
              },
            })
            .catch(() => {});
        }
      }
    });

    session.on(voice.AgentSessionEventTypes.UserInputTranscribed, (ev) => {
      if (ev && ev.isFinal && typeof ev.transcript === 'string') {
        controller
          .handleUserUtterance({ text: ev.transcript, providerLang: ev.language })
          .catch(() => {});
      }
    });

    session.on(voice.AgentSessionEventTypes.ConversationItemAdded, (ev) => {
      const item = ev && ev.item;
      if (!item || (item.role !== 'user' && item.role !== 'assistant')) {
        return;
      }
      const text = typeof item.textContent === 'string'
        ? item.textContent
        : Array.isArray(item.content)
          ? item.content.map((c) => (typeof c === 'string' ? c : (c && c.text) || '')).join(' ')
          : '';
      if (!text.trim()) {
        return;
      }
      const messageId = item.id ? String(item.id) : `${sessionId}:m:${messageSeq}`;
      const seq = messageSeq;
      messageSeq += 1;
      const msg = {
        messageId,
        seq,
        role: item.role,
        text: text.trim().slice(0, 4000),
        language: controller.getState().currentLanguage,
        interrupted: Boolean(item.interrupted),
      };
      if (item.role === 'assistant' && item.interrupted) {
        diagMetrics.acceptedInterruptions += 1;
        publishVoiceState('interrupted');
        const bargeInCancelMs =
          diagMetrics.lastUserSpeechAt > 0 ? Date.now() - diagMetrics.lastUserSpeechAt : undefined;
        emitTurnTelemetry('barge_in', { bargeInCancelMs, interrupted: true });
        if (isDevDiagnostics) {
          logger.debug(
            {
              jobId,
              sessionId,
              acceptedInterruptions: diagMetrics.acceptedInterruptions,
              falseInterruptions: diagMetrics.falseInterruptions,
              stopLatencyMs: bargeInCancelMs,
            },
            'Voice diagnostics: accepted user interruption'
          );
        }
      }
      if (item.role === 'assistant') {
        emitTurnTelemetry('turn_complete', {
          durationMs:
            diagMetrics.lastUserSpeechEndAt > 0
              ? Date.now() - diagMetrics.lastUserSpeechEndAt
              : undefined,
          interrupted: Boolean(item.interrupted),
          language: controller.getState().currentLanguage,
        });
      }
      if (item.role === 'assistant' && lastSources.length > 0) {
        msg.grounded = true;
        msg.sources = lastSources.map((s) => ({
          documentId: s.documentId,
          chunkIndex: s.chunkIndex,
          page: s.page,
        }));
        lastSources = [];
      }
      pendingMessages.push(msg);
      flushMessages(3).catch(() => {});
    });

    session.on(voice.AgentSessionEventTypes.Error, (ev) => {
      const errObj = ev && ev.error;
      const code = (errObj && errObj.code) || 'AGENT_PIPELINE_ERROR';
      agentLogger.error(
        {
          jobId,
          roomName,
          sessionId,
          code,
          err: {
            name: errObj && errObj.name,
            message: errObj && errObj.message,
          },
        },
        'Agent pipeline error'
      );
      webClient
        .request('POST', `/internal/v1/sessions/${encodeURIComponent(sessionId)}/events`, {
          eventId: `${sessionId}:error:${crypto.randomUUID()}`,
          type: 'error',
          data: { code },
        })
        .catch(() => {});
    });

    try {
      await claimAndConnectPromise;
    } catch (err) {
      agentLogger.error(
        {
          jobId,
          roomName,
          sessionId,
          err: { name: err && err.name, code: err && err.code, message: err && err.message },
        },
        'Failed to claim session or connect to room; leaving'
      );
      ctx.shutdown('connect_failed');
      return;
    }
    agentLogger.info(
      { jobId, roomName, sessionId, agentConnectMs: Date.now() - claimStartMs },
      'Agent connected to room'
    );

    let activated = false;

    async function handleParticipant(participant) {
      if (!participant) {
        return;
      }
      if (participant.identity !== sessionContext.participantIdentity) {
        agentLogger.warn({ jobId, roomName, sessionId }, 'Unexpected participant identity joined; leaving');
        ctx.shutdown('identity_mismatch');
        return;
      }
      controller.handleUserReconnected();
      if (activated) {
        return;
      }
      try {
        await webClient.request(
          'POST',
          `/internal/v1/sessions/${encodeURIComponent(sessionId)}/activate`,
          { participantIdentity: participant.identity }
        );
        activated = true;
        agentLogger.info({ jobId, roomName, sessionId }, 'Session activated');

        const agent = new voice.Agent({
          instructions: controller.getInstructions(),
          tools: {
            search_documents: createSearchDocumentsTool({
              sessionId,
              webClient,
              onSources: (sources) => {
                lastSources = sources;
              },
              onUnavailable: () => {
                lastSources = [];
              },
              onTelemetry: (ragStats) => {
                emitTurnTelemetry('rag_search', ragStats);
              },
            }),
            end_session: createEndSessionTool({
              onEnd: (reason) => controller.finishSession(reason),
            }),
          },
        });
        activeAgent = agent;
        void lastSources;
        await session.start({ agent, room: ctx.room });
        await controller.start();

        tickTimer = setInterval(() => {
          controller.tickTimers().catch(() => {});
        }, 1000);
        tickTimer.unref?.();
      } catch (err) {
        agentLogger.error(
          {
            jobId,
            roomName,
            sessionId,
            err: { name: err && err.name, code: err && err.code, message: err && err.message },
          },
          'Failed to activate or start agent session; leaving'
        );
        ctx.shutdown('activate_failed');
      }
    }

    ctx.room.on('participantConnected', (participant) => {
      handleParticipant(participant).catch(() => {});
    });

    for (const participant of ctx.room.remoteParticipants.values()) {
      await handleParticipant(participant);
    }

    ctx.room.on('participantDisconnected', (participant) => {
      if (participant && participant.identity === sessionContext.participantIdentity) {
        controller.handleUserDisconnected();
      }
      agentLogger.info({ jobId, roomName, sessionId, identity: participant.identity }, 'Participant disconnected');
    });

    ctx.room.on('disconnected', () => {
      agentLogger.info({ jobId, roomName, sessionId }, 'Room disconnected');
    });
  },
});

module.exports.DEFAULT_TURN_HANDLING = DEFAULT_TURN_HANDLING;
