'use strict';

const crypto = require('node:crypto');
const mongoose = require('mongoose');
const EmailOtp = require('../models/EmailOtp');
const AppError = require('../utils/AppError');

const OTP_LENGTH = 6;
const OTP_TTL_MS = 5 * 60 * 1000;
const RESEND_COOLDOWN_MS = 60 * 1000;
const MAX_VERIFY_ATTEMPTS = 5;
const RESET_GRANT_TTL_MS = 10 * 60 * 1000;
const RECORD_CLEANUP_TTL_MS = 15 * 60 * 1000;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const VALID_PURPOSES = new Set(['registration', 'password_reset']);

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function validatePurpose(purpose = 'registration') {
  if (!VALID_PURPOSES.has(purpose)) {
    throw new AppError('VALIDATION_ERROR', 400, 'Invalid OTP purpose');
  }
  return purpose;
}

function validateEmailOrThrow(email) {
  const normalized = normalizeEmail(email);
  if (!normalized || normalized.length > 254 || !EMAIL_RE.test(normalized)) {
    throw new AppError('VALIDATION_ERROR', 400, 'A valid email address is required');
  }
  return normalized;
}

function generateNumericOtp() {
  return crypto.randomInt(100000, 1000000).toString();
}

function hashOtp(email, otp, purpose = 'registration') {
  const normalized = normalizeEmail(email);
  const p = validatePurpose(purpose);
  return crypto
    .createHash('sha256')
    .update(`${p}:${normalized}:${String(otp || '')}`)
    .digest('hex');
}

function hashGrant(rawGrant) {
  return crypto.createHash('sha256').update(String(rawGrant || '')).digest('hex');
}

function timingSafeHexEqual(hexA, hexB) {
  if (typeof hexA !== 'string' || typeof hexB !== 'string' || hexA.length !== hexB.length) {
    return false;
  }
  try {
    return crypto.timingSafeEqual(Buffer.from(hexA, 'hex'), Buffer.from(hexB, 'hex'));
  } catch {
    return false;
  }
}

function maskEmail(email) {
  const normalized = normalizeEmail(email);
  const parts = normalized.split('@');
  if (parts.length !== 2) {
    return '***';
  }
  const [local, domain] = parts;
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}${'*'.repeat(Math.max(2, local.length - visible.length))}@${domain}`;
}

async function issueOtp(email, options = {}) {
  const normalized = validateEmailOrThrow(email);
  const purpose = validatePurpose(options.purpose || 'registration');
  const ttlMs = typeof options.ttlMs === 'number' ? options.ttlMs : OTP_TTL_MS;
  const cooldownMs =
    typeof options.cooldownMs === 'number' ? options.cooldownMs : RESEND_COOLDOWN_MS;
  const now = new Date();

  const existing = await EmailOtp.findOne({ email: normalized, purpose });
  if (
    existing &&
    existing.resendAvailableAt &&
    existing.resendAvailableAt.getTime() > now.getTime()
  ) {
    const retryAfterSeconds = Math.ceil(
      (existing.resendAvailableAt.getTime() - now.getTime()) / 1000
    );
    throw new AppError(
      'OTP_COOLDOWN',
      429,
      `Please wait ${retryAfterSeconds} seconds before requesting another code`,
      [{ retryAfterSeconds }]
    );
  }

  const otp = generateNumericOtp();
  const otpHash = hashOtp(normalized, otp, purpose);
  const expiresAt = new Date(now.getTime() + ttlMs);
  const resendAvailableAt = new Date(now.getTime() + cooldownMs);
  const recordExpiresAt = new Date(now.getTime() + Math.max(ttlMs, RECORD_CLEANUP_TTL_MS));

  await EmailOtp.findOneAndUpdate(
    { email: normalized, purpose },
    {
      $set: {
        email: normalized,
        purpose,
        otpHash,
        expiresAt,
        resendAvailableAt,
        attempts: 0,
        verified: false,
        recordExpiresAt,
      },
      $unset: { verifiedAt: 1, resetGrantHash: 1, resetGrantExpiresAt: 1 },
    },
    { upsert: true, returnDocument: 'after' }
  );

  return {
    email: normalized,
    purpose,
    maskedEmail: maskEmail(normalized),
    otp,
    expiresInSeconds: Math.round(ttlMs / 1000),
    cooldownSeconds: Math.round(cooldownMs / 1000),
  };
}

async function verifyOtp(email, rawOtp, options = {}) {
  const normalized = validateEmailOrThrow(email);
  const purpose = validatePurpose(options.purpose || 'registration');
  const code = String(rawOtp || '').trim();
  if (!/^\d{6}$/.test(code)) {
    throw new AppError('VALIDATION_ERROR', 400, 'Please enter a valid 6-digit verification code');
  }

  const record = await EmailOtp.findOne({ email: normalized, purpose }).select('+otpHash');
  if (!record || !record.otpHash || !record.expiresAt) {
    throw new AppError('INVALID_OTP', 400, 'Verification code is invalid or has expired');
  }

  const now = new Date();
  if (record.expiresAt.getTime() <= now.getTime()) {
    await EmailOtp.updateOne(
      { _id: record._id },
      { $unset: { otpHash: 1, expiresAt: 1 } }
    );
    throw new AppError('OTP_EXPIRED', 400, 'Verification code has expired. Request a new code.');
  }

  if ((record.attempts || 0) >= MAX_VERIFY_ATTEMPTS) {
    await EmailOtp.updateOne(
      { _id: record._id },
      { $unset: { otpHash: 1, expiresAt: 1 } }
    );
    throw new AppError(
      'OTP_MAX_ATTEMPTS',
      429,
      'Too many incorrect attempts. Please request a new verification code.'
    );
  }

  const candidateHash = hashOtp(normalized, code, purpose);
  if (!timingSafeHexEqual(record.otpHash, candidateHash)) {
    const updated = await EmailOtp.findOneAndUpdate(
      { _id: record._id },
      { $inc: { attempts: 1 } },
      { returnDocument: 'after' }
    );
    const attemptsUsed = (updated && updated.attempts) || MAX_VERIFY_ATTEMPTS;
    if (attemptsUsed >= MAX_VERIFY_ATTEMPTS) {
      await EmailOtp.updateOne(
        { _id: record._id },
        { $unset: { otpHash: 1, expiresAt: 1 } }
      );
      throw new AppError(
        'OTP_MAX_ATTEMPTS',
        429,
        'Too many incorrect attempts. Please request a new verification code.'
      );
    }
    throw new AppError(
      'INVALID_OTP',
      400,
      `Incorrect verification code. ${MAX_VERIFY_ATTEMPTS - attemptsUsed} attempts remaining.`
    );
  }

  const setPatch = {
    verified: true,
    verifiedAt: now,
    recordExpiresAt: new Date(now.getTime() + RECORD_CLEANUP_TTL_MS),
  };

  let resetGrant = null;
  if (purpose === 'password_reset') {
    resetGrant = crypto.randomBytes(32).toString('hex');
    setPatch.resetGrantHash = hashGrant(resetGrant);
    setPatch.resetGrantExpiresAt = new Date(now.getTime() + RESET_GRANT_TTL_MS);
  }

  // Atomic single-use consumption of the OTP hash
  const verifiedRecord = await EmailOtp.findOneAndUpdate(
    {
      _id: record._id,
      purpose,
      otpHash: record.otpHash,
      expiresAt: mongoose.trusted({ $gt: now }),
    },
    {
      $set: setPatch,
      $unset: { otpHash: 1, expiresAt: 1 },
    },
    { returnDocument: 'after' }
  );

  if (!verifiedRecord) {
    throw new AppError('INVALID_OTP', 400, 'Verification code is invalid or has expired');
  }

  return {
    email: normalized,
    purpose,
    verified: true,
    verifiedAt: verifiedRecord.verifiedAt,
    resetGrant,
  };
}

async function consumeVerifiedEmail(email, purpose = 'registration') {
  const normalized = normalizeEmail(email);
  const p = validatePurpose(purpose);
  const record = await EmailOtp.findOneAndDelete({
    email: normalized,
    purpose: p,
    verified: true,
  });
  return Boolean(record);
}

async function consumePasswordResetGrant(email, rawGrant) {
  const normalized = validateEmailOrThrow(email);
  if (typeof rawGrant !== 'string' || rawGrant.length < 32) {
    return false;
  }
  const grantHash = hashGrant(rawGrant);
  const now = new Date();
  const consumed = await EmailOtp.findOneAndDelete({
    email: normalized,
    purpose: 'password_reset',
    verified: true,
    resetGrantHash: grantHash,
    resetGrantExpiresAt: mongoose.trusted({ $gt: now }),
  });
  return Boolean(consumed);
}

async function clearOtp(email, purpose = 'registration') {
  const normalized = normalizeEmail(email);
  if (!normalized) {
    return;
  }
  const p = validatePurpose(purpose);
  await EmailOtp.deleteOne({ email: normalized, purpose: p });
}

module.exports = {
  normalizeEmail,
  validatePurpose,
  validateEmailOrThrow,
  generateNumericOtp,
  hashOtp,
  hashGrant,
  timingSafeHexEqual,
  maskEmail,
  issueOtp,
  verifyOtp,
  consumeVerifiedEmail,
  consumePasswordResetGrant,
  clearOtp,
  OTP_LENGTH,
  OTP_TTL_MS,
  RESEND_COOLDOWN_MS,
  MAX_VERIFY_ATTEMPTS,
  RESET_GRANT_TTL_MS,
};
