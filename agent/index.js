'use strict';

const path = require('node:path');
const { cli, WorkerOptions } = require('@livekit/agents');
const { env, assertAgentEnv } = require('../src/config/env');
const logger = require('../src/utils/logger');

function startAgentWorker() {
  assertAgentEnv(env);

  logger.info(
    {
      agentName: env.AGENT_NAME,
      sttProvider: env.STT_PROVIDER,
      ttsProvider: env.TTS_PROVIDER,
      llmProvider: env.LLM_PROVIDER,
    },
    'Starting VOXORA LiveKit agent worker'
  );

  cli.runApp(
    new WorkerOptions({
      agent: path.resolve(__dirname, 'agent.js'),
      agentName: env.AGENT_NAME,
      wsURL: env.LIVEKIT_URL,
      apiKey: env.LIVEKIT_API_KEY,
      apiSecret: env.LIVEKIT_API_SECRET,
      initializeProcessTimeout: 30_000,
    })
  );
}

if (require.main === module) {
  try {
    startAgentWorker();
  } catch (err) {
    logger.fatal(
      { err: { name: err && err.name ? err.name : 'Error', message: err && err.message ? err.message : 'Startup failed' } },
      'Failed to start agent worker'
    );
    process.exit(1);
  }
}

module.exports = { startAgentWorker };
