'use strict';

const { Schema, model } = require('mongoose');

const emailOtpSchema = new Schema(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    otpHash: {
      type: String,
      select: false,
    },
    expiresAt: {
      type: Date,
    },
    resendAvailableAt: {
      type: Date,
    },
    attempts: {
      type: Number,
      default: 0,
    },
    verified: {
      type: Boolean,
      default: false,
    },
    verifiedAt: {
      type: Date,
    },
    recordExpiresAt: {
      type: Date,
      required: true,
    },
  },
  {
    timestamps: true,
    strict: 'throw',
  }
);

emailOtpSchema.index({ recordExpiresAt: 1 }, { expireAfterSeconds: 0 });

const EmailOtp = model('EmailOtp', emailOtpSchema);

module.exports = EmailOtp;
