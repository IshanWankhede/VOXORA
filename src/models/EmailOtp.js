'use strict';

const { Schema, model } = require('mongoose');

const OTP_PURPOSES = ['registration', 'password_reset'];

const emailOtpSchema = new Schema(
  {
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },
    purpose: {
      type: String,
      enum: OTP_PURPOSES,
      default: 'registration',
      required: true,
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
    resetGrantHash: {
      type: String,
      select: false,
    },
    resetGrantExpiresAt: {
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

emailOtpSchema.index({ email: 1, purpose: 1 }, { unique: true });
emailOtpSchema.index({ recordExpiresAt: 1 }, { expireAfterSeconds: 0 });

const EmailOtp = model('EmailOtp', emailOtpSchema);

module.exports = EmailOtp;
module.exports.OTP_PURPOSES = OTP_PURPOSES;
