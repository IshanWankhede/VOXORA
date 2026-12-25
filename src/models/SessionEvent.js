'use strict';

const { Schema, model } = require('mongoose');

const sessionEventSchema = new Schema(
  {
    voiceSessionId: {
      type: Schema.Types.ObjectId,
      ref: 'VoiceSession',
      required: true,
    },
    eventId: {
      type: String,
      required: true,
    },
    source: {
      type: String,
      enum: ['web', 'agent', 'livekit'],
      required: true,
    },
    type: {
      type: String,
      required: true,
    },
    data: {
      type: Schema.Types.Mixed,
    },
    occurredAt: {
      type: Date,
      required: true,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
  },
  {
    timestamps: true,
    strict: 'throw',
  }
);

sessionEventSchema.index({ source: 1, eventId: 1 }, { unique: true });
sessionEventSchema.index({ voiceSessionId: 1, occurredAt: 1 });
sessionEventSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const SessionEvent = model('SessionEvent', sessionEventSchema);

module.exports = SessionEvent;
