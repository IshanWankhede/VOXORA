'use strict';

const { Schema, model } = require('mongoose');

const refreshTokenSchema = new Schema(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    tokenHash: {
      type: String,
      required: true,
      unique: true,
    },
    familyId: {
      type: String,
      required: true,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    revokedAt: {
      type: Date,
      default: null,
    },
    replacedByTokenId: {
      type: Schema.Types.ObjectId,
      ref: 'RefreshToken',
      default: null,
    },
    rememberMe: {
      type: Boolean,
      default: false,
    },
    userAgent: {
      type: String,
      maxlength: 256,
    },
    ip: {
      type: String,
      maxlength: 64,
    },
  },
  {
    collection: 'refreshtokens',
    timestamps: true,
    strict: 'throw',
  }
);

refreshTokenSchema.index({ userId: 1, revokedAt: 1 });
refreshTokenSchema.index({ familyId: 1 });
refreshTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const RefreshToken = model('RefreshToken', refreshTokenSchema);

module.exports = RefreshToken;
