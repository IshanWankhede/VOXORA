'use strict';

const { Schema, model } = require('mongoose');

const documentChunkSchema = new Schema(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'Admin',
      required: true,
    },
    documentId: {
      type: Schema.Types.ObjectId,
      ref: 'Document',
      required: true,
    },
    version: {
      type: Number,
      required: true,
    },
    index: {
      type: Number,
      required: true,
    },
    text: {
      type: String,
      required: true,
      maxlength: 4000,
    },
    page: {
      type: Number,
    },
    heading: {
      type: String,
    },
    tokenEstimate: {
      type: Number,
    },
    embedding: {
      type: [Number],
      required: true,
    },
  },
  {
    timestamps: true,
    strict: 'throw',
  }
);

documentChunkSchema.index({ documentId: 1, version: 1, index: 1 }, { unique: true });

const DocumentChunk = model('DocumentChunk', documentChunkSchema);

module.exports = DocumentChunk;
