'use strict';

const { Schema, model } = require('mongoose');

const voiceSessionSchema = new Schema(
  {
    sessionId: {
      type: String,
      required: true,
      unique: true,
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'Admin',
      required: true,
    },
    roomName: {
      type: String,
      required: true,
      unique: true,
    },
    participantIdentity: {
      type: String,
      required: true,
    },
    selectedDocumentIds: {
      type: [{ type: Schema.Types.ObjectId, ref: 'Document' }],
      validate: {
        validator: (v) => Array.isArray(v) && v.length >= 1 && v.length <= 5,
        message: 'Between 1 and 5 documents must be selected',
      },
    },
    documentSnapshot: [
      {
        documentId: Schema.Types.ObjectId,
        name: String,
        version: Number,
        _id: false,
      },
    ],
    status: {
      type: String,
      enum: ['pending', 'active', 'completed', 'failed', 'expired'],
      default: 'pending',
    },
    isOpen: {
      type: Boolean,
    },
    language: {
      type: String,
      enum: ['auto', 'en-IN', 'hi-IN', 'mr-IN'],
      default: 'auto',
    },
    languagesUsed: [
      {
        type: String,
        enum: ['en-IN', 'hi-IN', 'mr-IN'],
      },
    ],
    startedAt: Date,
    endedAt: Date,
    duration: Number,
    endReason: {
      type: String,
      enum: ['user', 'agent', 'idle', 'max_duration', 'disconnect', 'error', 'expired'],
    },
    error: {
      code: String,
      message: String,
    },
    metadata: {
      agentJobId: String,
      sttModel: String,
      ttsModel: String,
      llmModel: String,
      avgFirstAudioMs: Number,
      userTurns: Number,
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

voiceSessionSchema.index(
  { userId: 1, isOpen: 1 },
  { unique: true, partialFilterExpression: { isOpen: true } }
);
voiceSessionSchema.index({ userId: 1, createdAt: -1 });
voiceSessionSchema.index({ status: 1, updatedAt: 1 });

const VoiceSession = model('VoiceSession', voiceSessionSchema);

module.exports = VoiceSession;
