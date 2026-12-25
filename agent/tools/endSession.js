'use strict';

const { llm } = require('@livekit/agents');
const { z } = require('zod');
const { END_REASONS } = require('../../shared/conversation/state');

/**
 * Create the end_session tool strictly bound to the current session's onEnd callback.
 * It cannot accept a sessionId from the model or affect any other session.
 */
function createEndSessionTool({ onEnd }) {
  return llm.tool({
    description: 'End the current voice session politely when the user says goodbye or asks to end.',
    parameters: z.object({
      reason: z.enum(END_REASONS).default('user'),
    }),
    execute: async ({ reason }) => {
      const safeReason = END_REASONS.includes(reason) ? reason : 'user';
      await onEnd(safeReason);
      return { ended: true, reason: safeReason };
    },
  });
}

module.exports = { createEndSessionTool };
