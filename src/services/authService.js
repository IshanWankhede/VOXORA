'use strict';

const crypto = require('node:crypto');
const argon2 = require('argon2');
const mongoose = require('mongoose');
const User = require('../models/User');
const AppError = require('../utils/AppError');

const MIN_PASSWORD_LENGTH = 12;
const MAX_FAILED_LOGINS = 5;
const LOCKOUT_DURATION_MS = 15 * 60 * 1000;

let dummyHashPromise = null;

function getDummyHash() {
  if (!dummyHashPromise) {
    dummyHashPromise = argon2.hash(crypto.randomBytes(32).toString('hex'), {
      type: argon2.argon2id,
    });
  }
  return dummyHashPromise;
}

function toSafeAdmin(doc) {
  return {
    id: String(doc._id),
    email: doc.email,
    name: doc.name,
    role: doc.role || 'user',
    isEmailVerified: Boolean(doc.isEmailVerified),
    createdAt: doc.createdAt ? doc.createdAt.toISOString() : undefined,
  };
}

function hashToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken || '')).digest('hex');
}

function generateTokenPair(ttlMs) {
  const rawToken = crypto.randomBytes(32).toString('hex');
  return {
    rawToken,
    tokenHash: hashToken(rawToken),
    expiresAt: new Date(Date.now() + ttlMs),
  };
}

async function hashPassword(password) {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
    throw new AppError(
      'VALIDATION_ERROR',
      400,
      `Password must be at least ${MIN_PASSWORD_LENGTH} characters long`
    );
  }
  return argon2.hash(password, { type: argon2.argon2id });
}

async function verifyPassword(hash, password) {
  if (typeof hash !== 'string' || typeof password !== 'string') {
    return false;
  }
  try {
    return await argon2.verify(hash, password);
  } catch {
    return false;
  }
}

async function createAdmin({ email, name, password }) {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  const normalizedName = String(name || '').trim();

  if (!normalizedEmail || !normalizedEmail.includes('@')) {
    throw new AppError('VALIDATION_ERROR', 400, 'A valid email address is required');
  }
  if (!normalizedName || normalizedName.length > 80) {
    throw new AppError('VALIDATION_ERROR', 400, 'Name must be between 1 and 80 characters');
  }

  const passwordHash = await hashPassword(password);

  try {
    const admin = await User.create({
      email: normalizedEmail,
      name: normalizedName,
      passwordHash,
      role: 'admin',
      isEmailVerified: true,
      emailVerifiedAt: new Date(),
      active: true,
    });
    return toSafeAdmin(admin);
  } catch (err) {
    if (err && err.code === 11000) {
      throw new AppError('DUPLICATE_ADMIN', 409, 'An admin with this email already exists');
    }
    throw err;
  }
}

/**
 * Idempotently bootstrap the initial admin account if no admin exists yet.
 */
async function bootstrapAdmin({ email, name, password }) {
  const existing = await User.findOne({ role: 'admin' })
    .select('_id email name role isEmailVerified createdAt')
    .lean();

  if (existing) {
    return {
      created: false,
      reason: 'ADMIN_EXISTS',
      admin: toSafeAdmin(existing),
    };
  }

  const normalizedEmail = String(email || '').trim().toLowerCase();
  const normalizedName = String(name || '').trim();

  if (!normalizedName || normalizedName.length > 80) {
    throw new AppError('VALIDATION_ERROR', 400, 'Name must be between 1 and 80 characters');
  }
  if (!normalizedEmail || normalizedEmail.length > 254 || !EMAIL_RE.test(normalizedEmail)) {
    throw new AppError('VALIDATION_ERROR', 400, 'A valid email address is required');
  }

  const admin = await createAdmin({
    email: normalizedEmail,
    name: normalizedName,
    password,
  });

  return {
    created: true,
    admin,
  };
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function registerUser({
  name,
  email,
  password,
  confirmPassword,
  acceptTerms,
  isEmailVerified = false,
}) {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  const normalizedName = String(name || '').trim();

  if (!normalizedName || normalizedName.length > 80) {
    throw new AppError('VALIDATION_ERROR', 400, 'Full name must be between 1 and 80 characters');
  }
  if (!normalizedEmail || normalizedEmail.length > 254 || !EMAIL_RE.test(normalizedEmail)) {
    throw new AppError('VALIDATION_ERROR', 400, 'A valid email address is required');
  }
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
    throw new AppError(
      'VALIDATION_ERROR',
      400,
      `Password must be at least ${MIN_PASSWORD_LENGTH} characters long`
    );
  }
  if (password !== confirmPassword) {
    throw new AppError('VALIDATION_ERROR', 400, 'Passwords do not match');
  }
  if (acceptTerms !== true) {
    throw new AppError('VALIDATION_ERROR', 400, 'You must accept the Terms and Conditions');
  }

  const passwordHash = await hashPassword(password);

  try {
    const user = await User.create({
      email: normalizedEmail,
      name: normalizedName,
      passwordHash,
      role: 'user',
      isEmailVerified: Boolean(isEmailVerified),
      emailVerifiedAt: isEmailVerified ? new Date() : undefined,
      acceptedTermsAt: new Date(),
      active: true,
    });
    return toSafeAdmin(user);
  } catch (err) {
    if (err && err.code === 11000) {
      throw new AppError('DUPLICATE_ACCOUNT', 409, 'An account with this email already exists');
    }
    throw err;
  }
}

async function emailExists(email) {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  if (!normalizedEmail) {
    return false;
  }
  const existing = await User.findOne({ email: normalizedEmail }).select('_id');
  return Boolean(existing);
}

async function markEmailVerifiedByEmail(email) {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  const user = await User.findOneAndUpdate(
    { email: normalizedEmail, active: true },
    {
      $set: { isEmailVerified: true, emailVerifiedAt: new Date() },
      $unset: { emailVerificationTokenHash: 1, emailVerificationExpires: 1 },
    },
    { returnDocument: 'after' }
  );
  return user ? toSafeAdmin(user) : null;
}

async function updateProfile({ userId, name }) {
  if (!userId || !mongoose.isValidObjectId(userId)) {
    throw new AppError('UNAUTHENTICATED', 401, 'Authentication required');
  }
  const normalizedName = String(name || '').trim();
  if (!normalizedName || normalizedName.length > 80) {
    throw new AppError('VALIDATION_ERROR', 400, 'Full name must be between 1 and 80 characters');
  }

  const user = await User.findOneAndUpdate(
    { _id: userId, active: true },
    { $set: { name: normalizedName } },
    { returnDocument: 'after', runValidators: true }
  );
  if (!user) {
    throw new AppError('UNAUTHENTICATED', 401, 'Authentication required');
  }
  return toSafeAdmin(user);
}

async function authenticate({ email, password }) {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  const admin = await User.findOne({ email: normalizedEmail }).select('+passwordHash');

  if (!admin || !admin.active) {
    const dummyHash = await getDummyHash();
    await verifyPassword(dummyHash, password);
    throw new AppError('INVALID_CREDENTIALS', 401, 'Invalid email or password');
  }

  if (admin.lockedUntil && admin.lockedUntil.getTime() > Date.now()) {
    throw new AppError(
      'ACCOUNT_LOCKED',
      423,
      'Account is temporarily locked. Please try again later.'
    );
  }

  const isValid = await verifyPassword(admin.passwordHash, password);

  if (!isValid) {
    admin.failedLogins = (admin.failedLogins || 0) + 1;
    if (admin.failedLogins >= MAX_FAILED_LOGINS) {
      admin.lockedUntil = new Date(Date.now() + LOCKOUT_DURATION_MS);
    }
    await admin.save();

    if (admin.lockedUntil && admin.lockedUntil.getTime() > Date.now()) {
      throw new AppError(
        'ACCOUNT_LOCKED',
        423,
        'Account is temporarily locked. Please try again later.'
      );
    }

    throw new AppError('INVALID_CREDENTIALS', 401, 'Invalid email or password');
  }

  admin.failedLogins = 0;
  admin.lockedUntil = undefined;
  admin.lastLoginAt = new Date();
  await admin.save();

  if (!admin.isEmailVerified) {
    throw new AppError(
      'EMAIL_NOT_VERIFIED',
      403,
      'Please verify your email address before signing in.'
    );
  }

  return toSafeAdmin(admin);
}

async function getAdminById(adminId) {
  if (!adminId || !mongoose.isValidObjectId(adminId)) {
    throw new AppError('UNAUTHENTICATED', 401, 'Authentication required');
  }
  const admin = await User.findOne({ _id: adminId, active: true });
  if (!admin) {
    throw new AppError('UNAUTHENTICATED', 401, 'Authentication required');
  }
  return toSafeAdmin(admin);
}

async function destroyOtherSessions(adminId, currentSessionId) {
  if (mongoose.connection.readyState !== 1) {
    return 0;
  }
  const sessionsCollection = mongoose.connection.collection('sessions');
  const result = await sessionsCollection.deleteMany({
    'session.adminId': String(adminId),
    _id: { $ne: currentSessionId },
  });
  return result.deletedCount || 0;
}

async function changePassword({ adminId, currentPassword, newPassword, currentSessionId }) {
  if (typeof newPassword !== 'string' || newPassword.length < MIN_PASSWORD_LENGTH) {
    throw new AppError(
      'VALIDATION_ERROR',
      400,
      `New password must be at least ${MIN_PASSWORD_LENGTH} characters long`
    );
  }

  const admin = await User.findOne({ _id: adminId, active: true }).select('+passwordHash');
  if (!admin) {
    throw new AppError('UNAUTHENTICATED', 401, 'Authentication required');
  }

  const currentValid = await verifyPassword(admin.passwordHash, currentPassword);
  if (!currentValid) {
    throw new AppError('INVALID_CREDENTIALS', 401, 'Current password is incorrect');
  }

  admin.passwordHash = await hashPassword(newPassword);
  await admin.save();

  const revokedSessions = await destroyOtherSessions(admin._id, currentSessionId);

  return {
    admin: toSafeAdmin(admin),
    revokedSessions,
  };
}

const EMAIL_VERIFY_TTL_MS = 60 * 60 * 1000;
const PASSWORD_RESET_TTL_MS = 30 * 60 * 1000;

async function issueEmailVerification(userId, ttlMs = EMAIL_VERIFY_TTL_MS) {
  if (!userId || !mongoose.isValidObjectId(userId)) {
    throw new AppError('UNAUTHENTICATED', 401, 'Authentication required');
  }
  const user = await User.findOne({ _id: userId, active: true });
  if (!user) {
    throw new AppError('UNAUTHENTICATED', 401, 'Authentication required');
  }
  if (user.isEmailVerified) {
    return { alreadyVerified: true, user: toSafeAdmin(user) };
  }
  const { rawToken, tokenHash, expiresAt } = generateTokenPair(ttlMs);
  user.emailVerificationTokenHash = tokenHash;
  user.emailVerificationExpires = expiresAt;
  await user.save();
  return {
    alreadyVerified: false,
    user: toSafeAdmin(user),
    rawToken,
    expiresMinutes: Math.max(1, Math.round(ttlMs / 60000)),
  };
}

async function verifyEmailByToken(rawToken) {
  if (typeof rawToken !== 'string' || rawToken.trim().length < 32) {
    throw new AppError('INVALID_TOKEN', 400, 'Verification link is invalid or has expired');
  }
  const tokenHash = hashToken(rawToken.trim());
  const now = new Date();
  const user = await User.findOneAndUpdate(
    {
      emailVerificationTokenHash: tokenHash,
      emailVerificationExpires: mongoose.trusted({ $gt: now }),
      active: true,
    },
    {
      $set: { isEmailVerified: true, emailVerifiedAt: now },
      $unset: { emailVerificationTokenHash: 1, emailVerificationExpires: 1 },
    },
    { returnDocument: 'after' }
  );
  if (!user) {
    throw new AppError('INVALID_TOKEN', 400, 'Verification link is invalid or has expired');
  }
  return toSafeAdmin(user);
}

async function requestPasswordReset(email, ttlMs = PASSWORD_RESET_TTL_MS) {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  if (!normalizedEmail || !EMAIL_RE.test(normalizedEmail)) {
    return { found: false };
  }
  const user = await User.findOne({ email: normalizedEmail, active: true });
  if (!user) {
    return { found: false };
  }
  const { rawToken, tokenHash, expiresAt } = generateTokenPair(ttlMs);
  user.passwordResetTokenHash = tokenHash;
  user.passwordResetExpires = expiresAt;
  await user.save();
  return {
    found: true,
    user: toSafeAdmin(user),
    rawToken,
    expiresMinutes: Math.max(1, Math.round(ttlMs / 60000)),
  };
}

async function resetPasswordWithToken({ rawToken, newPassword, confirmPassword }) {
  if (typeof rawToken !== 'string' || rawToken.trim().length < 32) {
    throw new AppError('INVALID_TOKEN', 400, 'Password reset link is invalid or has expired');
  }
  if (typeof newPassword !== 'string' || newPassword.length < MIN_PASSWORD_LENGTH) {
    throw new AppError(
      'VALIDATION_ERROR',
      400,
      `New password must be at least ${MIN_PASSWORD_LENGTH} characters long`
    );
  }
  if (newPassword !== confirmPassword) {
    throw new AppError('VALIDATION_ERROR', 400, 'Passwords do not match');
  }

  const tokenHash = hashToken(rawToken.trim());
  const passwordHash = await hashPassword(newPassword);
  const now = new Date();

  const user = await User.findOneAndUpdate(
    {
      passwordResetTokenHash: tokenHash,
      passwordResetExpires: mongoose.trusted({ $gt: now }),
      active: true,
    },
    {
      $set: { passwordHash, failedLogins: 0 },
      $unset: { passwordResetTokenHash: 1, passwordResetExpires: 1, lockedUntil: 1 },
    },
    { returnDocument: 'after' }
  );

  if (!user) {
    throw new AppError('INVALID_TOKEN', 400, 'Password reset link is invalid or has expired');
  }

  await destroyOtherSessions(user._id, null);
  return toSafeAdmin(user);
}

async function resetPasswordByEmail({ email, newPassword, confirmPassword }) {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  if (!normalizedEmail || !EMAIL_RE.test(normalizedEmail)) {
    throw new AppError('VALIDATION_ERROR', 400, 'A valid email address is required');
  }
  if (typeof newPassword !== 'string' || newPassword.length < MIN_PASSWORD_LENGTH) {
    throw new AppError(
      'VALIDATION_ERROR',
      400,
      `New password must be at least ${MIN_PASSWORD_LENGTH} characters long`
    );
  }
  if (newPassword !== confirmPassword) {
    throw new AppError('VALIDATION_ERROR', 400, 'Passwords do not match');
  }

  const passwordHash = await hashPassword(newPassword);
  const user = await User.findOneAndUpdate(
    { email: normalizedEmail, active: true },
    {
      $set: { passwordHash, failedLogins: 0 },
      $unset: {
        passwordResetTokenHash: 1,
        passwordResetExpires: 1,
        lockedUntil: 1,
      },
    },
    { returnDocument: 'after' }
  );

  if (!user) {
    throw new AppError('INVALID_RESET_GRANT', 400, 'Unable to reset password for this account');
  }

  await destroyOtherSessions(user._id, null);
  return toSafeAdmin(user);
}

module.exports = {
  hashPassword,
  verifyPassword,
  hashToken,
  createAdmin,
  bootstrapAdmin,
  registerUser,
  emailExists,
  markEmailVerifiedByEmail,
  updateProfile,
  authenticate,
  getAdminById,
  changePassword,
  issueEmailVerification,
  verifyEmailByToken,
  requestPasswordReset,
  resetPasswordWithToken,
  resetPasswordByEmail,
  MIN_PASSWORD_LENGTH,
  MAX_FAILED_LOGINS,
  LOCKOUT_DURATION_MS,
  EMAIL_VERIFY_TTL_MS,
  PASSWORD_RESET_TTL_MS,
};
