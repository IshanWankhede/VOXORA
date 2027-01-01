'use strict';

const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const RefreshToken = require('../models/RefreshToken');
const User = require('../models/User');
const { env } = require('../config/env');

const ACCESS_COOKIE_NAME = 'voxora.at';
const REFRESH_COOKIE_NAME = 'voxora.rt';
const OTP_STATE_COOKIE_NAME = 'voxora.otp';
const CONCURRENT_GRACE_MS = 2000;
const REMEMBER_ME_TTL_SECONDS = 30 * 24 * 60 * 60;

const DEV_FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');

function getSigningSecret() {
  const secret = env.JWT_ACCESS_SECRET || env.SESSION_SECRET || DEV_FALLBACK_SECRET;
  if (!secret) {
    throw new Error('JWT_ACCESS_SECRET is required');
  }
  return secret;
}

function hashRefreshToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken || '')).digest('hex');
}

function toSafeUser(doc) {
  return {
    id: String(doc._id || doc.id),
    email: doc.email,
    name: doc.name,
    role: doc.role || 'user',
    isEmailVerified: Boolean(doc.isEmailVerified),
    createdAt: doc.createdAt instanceof Date ? doc.createdAt.toISOString() : doc.createdAt,
  };
}

function mintAccessToken(user, ttlSeconds = env.JWT_ACCESS_TTL_SECONDS) {
  return jwt.sign(
    {
      role: user.role || 'user',
      name: user.name,
      email: user.email,
      isEmailVerified: Boolean(user.isEmailVerified),
      type: 'access',
    },
    getSigningSecret(),
    {
      subject: String(user.id || user._id),
      expiresIn: ttlSeconds,
      issuer: 'voxora',
      audience: 'voxora-app',
    }
  );
}

function verifyAccessToken(token) {
  if (typeof token !== 'string' || !token.trim()) {
    return { valid: false, expired: false, payload: null };
  }
  try {
    const payload = jwt.verify(token, getSigningSecret(), {
      algorithms: ['HS256'],
      issuer: 'voxora',
      audience: 'voxora-app',
    });
    if (!payload || payload.type !== 'access' || !payload.sub) {
      return { valid: false, expired: false, payload: null };
    }
    return {
      valid: true,
      expired: false,
      payload: {
        id: String(payload.sub),
        role: payload.role || 'user',
        name: payload.name || 'User',
        email: payload.email || '',
        isEmailVerified: Boolean(payload.isEmailVerified),
      },
    };
  } catch (err) {
    return {
      valid: false,
      expired: Boolean(err && err.name === 'TokenExpiredError'),
      payload: null,
    };
  }
}

function signOtpState(stateObj) {
  return jwt.sign(
    { ...stateObj, type: 'otp_state' },
    getSigningSecret(),
    { expiresIn: '30m', issuer: 'voxora', audience: 'voxora-otp' }
  );
}

function verifyOtpState(token) {
  if (typeof token !== 'string' || !token.trim()) {
    return {};
  }
  try {
    const decoded = jwt.verify(token, getSigningSecret(), {
      algorithms: ['HS256'],
      issuer: 'voxora',
      audience: 'voxora-otp',
    });
    if (!decoded || decoded.type !== 'otp_state') {
      return {};
    }
    return {
      pendingOtpEmail: decoded.pendingOtpEmail,
      verifiedEmail: decoded.verifiedEmail,
      pendingResetEmail: decoded.pendingResetEmail,
      passwordResetGrant: decoded.passwordResetGrant,
    };
  } catch {
    return {};
  }
}

async function issueRefreshToken({ userId, rememberMe = false, userAgent, ip, familyId, ttlSeconds }) {
  const effectiveTtl =
    typeof ttlSeconds === 'number'
      ? ttlSeconds
      : rememberMe
        ? Math.max(env.JWT_REFRESH_TTL_SECONDS, REMEMBER_ME_TTL_SECONDS)
        : env.JWT_REFRESH_TTL_SECONDS;
  const rawToken = crypto.randomBytes(48).toString('hex');
  const tokenHash = hashRefreshToken(rawToken);
  const expiresAt = new Date(Date.now() + effectiveTtl * 1000);
  const doc = await RefreshToken.create({
    userId,
    tokenHash,
    familyId: familyId || crypto.randomUUID(),
    expiresAt,
    rememberMe: Boolean(rememberMe),
    userAgent: typeof userAgent === 'string' ? userAgent.slice(0, 256) : undefined,
    ip: typeof ip === 'string' ? ip.slice(0, 64) : undefined,
  });

  return {
    id: String(doc._id),
    rawToken,
    expiresAt,
    ttlSeconds: effectiveTtl,
    familyId: doc.familyId,
  };
}

async function issueAuthTokens({ user, rememberMe = false, userAgent, ip }) {
  const accessToken = mintAccessToken(user);
  const refresh = await issueRefreshToken({
    userId: user.id || user._id,
    rememberMe,
    userAgent,
    ip,
  });
  return {
    accessToken,
    refreshToken: refresh.rawToken,
    refreshExpiresAt: refresh.expiresAt,
    refreshTtlSeconds: refresh.ttlSeconds,
  };
}

const inFlightRotations = new Map();

async function rotateRefreshToken({ rawToken, userAgent, ip }) {
  if (typeof rawToken !== 'string' || rawToken.trim().length < 32) {
    return { ok: false, reason: 'INVALID_TOKEN' };
  }

  const tokenHash = hashRefreshToken(rawToken.trim());

  // Deduplicate simultaneous refresh calls from the same tab using the same token
  if (inFlightRotations.has(tokenHash)) {
    return inFlightRotations.get(tokenHash);
  }

  const promise = (async () => {
    const now = new Date();
    const claimed = await RefreshToken.findOneAndUpdate(
      {
        tokenHash,
        revokedAt: null,
        expiresAt: mongoose.trusted({ $gt: now }),
      },
      { $set: { revokedAt: now } },
      { returnDocument: 'before' }
    );

    if (claimed) {
      const user = await User.findOne({ _id: claimed.userId, active: true });
      if (!user) {
        return { ok: false, reason: 'USER_INACTIVE' };
      }

      const nextRefresh = await issueRefreshToken({
        userId: user._id,
        rememberMe: Boolean(claimed.rememberMe),
        userAgent,
        ip,
        familyId: claimed.familyId,
      });

      await RefreshToken.updateOne(
        { _id: claimed._id },
        { $set: { replacedByTokenId: new mongoose.Types.ObjectId(nextRefresh.id) } }
      );

      const safeUser = toSafeUser(user);
      const accessToken = mintAccessToken(safeUser);

      return {
        ok: true,
        user: safeUser,
        accessToken,
        refreshToken: nextRefresh.rawToken,
        refreshTtlSeconds: nextRefresh.ttlSeconds,
        rememberMe: Boolean(claimed.rememberMe),
      };
    }

    const existing = await RefreshToken.findOne({ tokenHash });
    if (!existing) {
      return { ok: false, reason: 'INVALID_TOKEN' };
    }
    if (existing.expiresAt <= now) {
      return { ok: false, reason: 'EXPIRED_TOKEN' };
    }

    // Revoked token presented again: check short grace window vs true reuse attack
    const msSinceRevoked = existing.revokedAt ? now.getTime() - existing.revokedAt.getTime() : Infinity;
    if (existing.replacedByTokenId && msSinceRevoked <= CONCURRENT_GRACE_MS) {
      return { ok: false, reason: 'CONCURRENT_REFRESH' };
    }

    // Reuse detected: revoke the entire token family immediately
    await RefreshToken.updateMany(
      { familyId: existing.familyId, revokedAt: null },
      { $set: { revokedAt: now } }
    );

    return {
      ok: false,
      reason: 'TOKEN_REUSE',
      userId: String(existing.userId),
      familyId: existing.familyId,
    };
  })();

  inFlightRotations.set(tokenHash, promise);
  try {
    return await promise;
  } finally {
    inFlightRotations.delete(tokenHash);
  }
}

async function revokeRefreshToken(rawToken) {
  if (typeof rawToken !== 'string' || !rawToken.trim()) {
    return false;
  }
  const tokenHash = hashRefreshToken(rawToken.trim());
  const res = await RefreshToken.updateOne(
    { tokenHash, revokedAt: null },
    { $set: { revokedAt: new Date() } }
  );
  return res.modifiedCount > 0;
}

async function revokeAllUserRefreshTokens(userId) {
  if (!userId || !mongoose.isValidObjectId(userId)) {
    return 0;
  }
  const res = await RefreshToken.updateMany(
    { userId: new mongoose.Types.ObjectId(String(userId)), revokedAt: null },
    { $set: { revokedAt: new Date() } }
  );
  return res.modifiedCount || 0;
}

function getCookieBaseOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.NODE_ENV === 'production',
    path: '/',
  };
}

function setAuthCookies(res, { accessToken, refreshToken, refreshTtlSeconds }) {
  const base = getCookieBaseOptions();
  res.cookie(ACCESS_COOKIE_NAME, accessToken, {
    ...base,
    maxAge: env.JWT_ACCESS_TTL_SECONDS * 1000,
  });
  res.cookie(REFRESH_COOKIE_NAME, refreshToken, {
    ...base,
    maxAge: (refreshTtlSeconds || env.JWT_REFRESH_TTL_SECONDS) * 1000,
  });
}

function clearAuthCookies(res) {
  const base = getCookieBaseOptions();
  res.clearCookie(ACCESS_COOKIE_NAME, base);
  res.clearCookie(REFRESH_COOKIE_NAME, base);
}

module.exports = {
  ACCESS_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
  OTP_STATE_COOKIE_NAME,
  mintAccessToken,
  verifyAccessToken,
  signOtpState,
  verifyOtpState,
  issueRefreshToken,
  issueAuthTokens,
  rotateRefreshToken,
  revokeRefreshToken,
  revokeAllUserRefreshTokens,
  setAuthCookies,
  clearAuthCookies,
  hashRefreshToken,
};
