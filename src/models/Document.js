'use strict';

const { Schema, model } = require('mongoose');

const ALLOWED_MIME_TYPES = [
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain',
];

const documentSchema = new Schema(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'Admin',
      required: true,
    },
    originalName: {
      type: String,
      required: true,
      maxlength: 200,
    },
    storageKey: {
      type: String,
      required: true,
    },
    storageProvider: {
      type: String,
      enum: ['local', 'cloudinary'],
      default: 'local',
    },
    cloudinary: {
      publicId: String,
      assetId: String,
      resourceType: String,
      deliveryType: String,
      format: String,
      version: Number,
    },
    previewText: {
      type: String,
      maxlength: 1000,
    },
    mimeType: {
      type: String,
      required: true,
      enum: ALLOWED_MIME_TYPES,
    },
    sizeBytes: {
      type: Number,
      required: true,
      min: 1,
    },
    sha256: {
      type: String,
      required: true,
      match: /^[a-f0-9]{64}$/,
    },
    status: {
      type: String,
      enum: ['queued', 'processing', 'ready', 'failed', 'deleting'],
      default: 'queued',
    },
    stage: {
      type: String,
    },
    error: {
      code: String,
      message: String,
    },
    warnings: {
      type: [String],
      default: [],
    },
    charCount: {
      type: Number,
      default: 0,
    },
    chunkCount: {
      type: Number,
      default: 0,
    },
    activeVersion: {
      type: Number,
      default: 0,
    },
    embeddingModel: {
      type: String,
    },
    embeddingDims: {
      type: Number,
    },
    attempts: {
      type: Number,
      default: 0,
    },
    leaseUntil: {
      type: Date,
    },
  },
  {
    timestamps: true,
    strict: 'throw',
  }
);

documentSchema.index({ userId: 1, sha256: 1 }, { unique: true });
documentSchema.index({ status: 1, leaseUntil: 1 });
documentSchema.index({ userId: 1, createdAt: -1 });

const Document = model('Document', documentSchema);

module.exports = Document;
module.exports.ALLOWED_MIME_TYPES = ALLOWED_MIME_TYPES;
