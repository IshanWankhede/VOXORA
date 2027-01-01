'use strict';

const AppError = require('../utils/AppError');
const { parseCookies } = require('../utils/cookies');
const {
  ACCESS_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
  verifyAccessToken,
  rotateRefreshToken,
  setAuthCookies,
  clearAuthCookies,
} = require('../services/jwtService');

function sanitizeReturnUrl(raw) {
  if (typeof raw !== 'string') {
    return '/';
  }
  const trimmed = raw.trim();
  if (
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed.includes('\\') ||
    trimmed.startsWith('/login') ||
    trimmed.startsWith('/register')
  ) {
    return '/';
  }
  return trimmed;
}

async function requireAuthPage(req, res, next) {
  const cookies = parseCookies(req);
  const accessCheck = verifyAccessToken(cookies[ACCESS_COOKIE_NAME]);

  if (accessCheck.valid) {
    res.locals.currentAdmin = accessCheck.payload;
    req.adminId = accessCheck.payload.id;
    req.userRole = accessCheck.payload.role;
    return next();
  }

  const refreshRaw = cookies[REFRESH_COOKIE_NAME];
  if (refreshRaw) {
    try {
      const rotated = await rotateRefreshToken({
        rawToken: refreshRaw,
        userAgent: req.get('user-agent'),
        ip: req.ip,
      });

      if (rotated.ok) {
        setAuthCookies(res, rotated);
        res.locals.currentAdmin = rotated.user;
        req.adminId = rotated.user.id;
        req.userRole = rotated.user.role;
        return next();
      }
    } catch {
      // Fall through to login redirect
    }
    clearAuthCookies(res);
  }

  const returnTo = req.method === 'GET' ? sanitizeReturnUrl(req.originalUrl) : '/';
  const target = returnTo !== '/' ? `/login?next=${encodeURIComponent(returnTo)}` : '/login';
  return res.redirect(target);
}

function requireAuthApi(req, _res, next) {
  const cookies = parseCookies(req);
  const accessCheck = verifyAccessToken(cookies[ACCESS_COOKIE_NAME]);

  if (!accessCheck.valid) {
    if (accessCheck.expired) {
      return next(new AppError('ACCESS_TOKEN_EXPIRED', 401, 'Access token expired'));
    }
    return next(new AppError('UNAUTHENTICATED', 401, 'Authentication required'));
  }

  req.adminId = accessCheck.payload.id;
  req.userRole = accessCheck.payload.role;
  req.authUser = accessCheck.payload;
  return next();
}

function requireGuestPage(req, res, next) {
  const cookies = parseCookies(req);
  const accessCheck = verifyAccessToken(cookies[ACCESS_COOKIE_NAME]);
  if (accessCheck.valid) {
    return res.redirect('/');
  }
  return next();
}

function requireRole(role) {
  return function checkRole(req, _res, next) {
    const currentRole = req.userRole;
    if (currentRole !== role) {
      return next(new AppError('FORBIDDEN', 403, 'Insufficient permissions'));
    }
    return next();
  };
}

module.exports = {
  requireAuthPage,
  requireAuthApi,
  requireGuestPage,
  requireRole,
  sanitizeReturnUrl,
};
