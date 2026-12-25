'use strict';

const { Schema, model } = require('mongoose');

const conversationMessageSchema = new Schema(
  {
    voiceSessionId: {
      type: Schema.Types.ObjectId,
      ref: 'VoiceSession',
      required: true,
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'Admin',
      required: true,
    },
    messageId: {
      type: String,
      required: true,
    },
    seq: {
      type: Number,
      required: true,
    },
    role: {
      type: String,
      enum: ['user', 'assistant'],
      required: true,
    },
    text: {
      type: String,
      required: true,
      maxlength: 4000,
    },
    language: {
      type: String,
      enum: ['en-IN', 'hi-IN', 'mr-IN'],
    },
    interrupted: {
      type: Boolean,
      default: false,
    },
    grounded: {
      type: Boolean,
    },
    sources: [
      {
        documentId: Schema.Types.ObjectId,
        chunkIndex: Number,
        page: Number,
        _id: false,
      },
    ],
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

conversationMessageSchema.index({ voiceSessionId: 1, messageId: 1 }, { unique: true });
conversationMessageSchema.index({ voiceSessionId: 1, seq: 1 });
conversationMessageSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const ConversationMessage = model('ConversationMessage', conversationMessageSchema);

module.exports = ConversationMessage;
