'use strict';

const mongoose = require('mongoose');
const Document = require('../models/Document');
const VoiceSession = require('../models/VoiceSession');
const { getDashboardAnalytics } = require('../services/analyticsService');
const authService = require('../services/authService');
const { defaultEmailService } = require('../services/emailService');
const emailTemplates = require('../services/emailTemplates');
const otpService = require('../services/otpService');
const { sanitizeReturnUrl } = require('../middleware/requireAuth');
const { env } = require('../config/env');

const NAV_ITEMS = Object.freeze([
  { id: 'overview', label: 'Overview', href: '/' },
  { id: 'documents', label: 'Documents', href: '/documents' },
  { id: 'voice', label: 'Voice Assistant', href: '/voice' },
  { id: 'history', label: 'History', href: '/history' },
  { id: 'settings', label: 'Settings', href: '/settings' },
]);

function renderMain(res, { title, activeNav, pageView, extra = {} }) {
  return res.render('layouts/main', {
    title,
    activeNav,
    navItems: NAV_ITEMS,
    pageView,
    ...extra,
  });
}

function renderLogin(req, res) {
  return res.render('layouts/auth', {
    title: 'Sign in',
    pageView: 'login',
    nextUrl: sanitizeReturnUrl(req.query.next),
    passwordResetSuccess: req.query.reset === '1',
  });
}

function renderRegister(req, res) {
  const emailConfigured = defaultEmailService.isConfigured();
  const pendingEmail = (req.session && req.session.pendingOtpEmail) || '';
  const verifiedEmail = (req.session && req.session.verifiedEmail) || '';
  return res.render('layouts/auth', {
    title: 'Create account',
    pageView: 'register',
    emailConfigured,
    pendingEmail,
    maskedPendingEmail: pendingEmail ? otpService.maskEmail(pendingEmail) : '',
    verifiedEmail,
  });
}

function renderForgotPassword(req, res) {
  const emailConfigured = defaultEmailService.isConfigured();
  const pendingResetEmail = (req.session && req.session.pendingResetEmail) || '';
  const resetGrant = req.session && req.session.passwordResetGrant;
  const resetVerifiedEmail = (resetGrant && resetGrant.email) || '';
  return res.render('layouts/auth', {
    title: 'Forgot password',
    pageView: 'forgot-password',
    emailConfigured,
    pendingResetEmail,
    maskedResetEmail: pendingResetEmail ? otpService.maskEmail(pendingResetEmail) : '',
    resetVerifiedEmail,
  });
}

function renderResetPassword(req, res) {
  const token = typeof req.query.token === 'string' ? req.query.token.trim() : '';
  return res.render('layouts/auth', {
    title: 'Reset password',
    pageView: 'reset-password',
    token,
    emailConfigured: defaultEmailService.isConfigured(),
  });
}

async function renderVerifyEmail(req, res) {
  const token = typeof req.query.token === 'string' ? req.query.token.trim() : '';
  let verified = false;
  let errorMessage = '';

  try {
    const user = await authService.verifyEmailByToken(token);
    verified = true;
    if (req.session && req.session.adminId === user.id) {
      req.session.isEmailVerified = true;
    }
    if (defaultEmailService.isConfigured()) {
      try {
        const baseUrl = (env.APP_BASE_URL || '').replace(/\/+$/, '');
        const tpl = emailTemplates.buildWelcomeEmail({
          name: user.name,
          dashboardUrl: `${baseUrl}/`,
        });
        await defaultEmailService.sendEmail({
          to: user.email,
          subject: tpl.subject,
          html: tpl.html,
          text: tpl.text,
        });
      } catch {
        // Welcome email failure must not undo verification
      }
    }
  } catch (err) {
    errorMessage =
      (err && err.message) || 'Verification link is invalid or has expired.';
  }

  return res.render('layouts/auth', {
    title: 'Email verification',
    pageView: 'verify-email',
    verified,
    errorMessage,
    isAuthenticated: Boolean(req.session && req.session.adminId),
  });
}

async function renderOverview(req, res) {
  let analytics = {
    readyDocuments: 0,
    processingDocuments: 0,
    totalSessions: 0,
    totalMinutes: 0,
    sessionsPerDay: [],
  };
  let isEmailVerified = true;

  if (mongoose.connection.readyState === 1 && req.session && req.session.adminId) {
    const [analyticsData, user] = await Promise.all([
      getDashboardAnalytics(req.session.adminId),
      authService.getAdminById(req.session.adminId).catch(() => null),
    ]);
    analytics = analyticsData;
    if (user) {
      isEmailVerified = Boolean(user.isEmailVerified);
    }
  }

  return renderMain(res, {
    title: 'Overview',
    activeNav: 'overview',
    pageView: 'overview',
    extra: {
      analytics,
      isEmailVerified,
      emailConfigured: defaultEmailService.isConfigured(),
      welcomeCreated: req.query.welcome === '1',
    },
  });
}

function renderDocuments(_req, res) {
  return renderMain(res, {
    title: 'Documents',
    activeNav: 'documents',
    pageView: 'documents',
  });
}

function renderUpload(_req, res) {
  return renderMain(res, {
    title: 'Upload document',
    activeNav: 'documents',
    pageView: 'upload',
  });
}

function renderDocumentDetail(req, res) {
  return renderMain(res, {
    title: 'Document detail',
    activeNav: 'documents',
    pageView: 'document-detail',
    extra: {
      documentId: req.params.id,
    },
  });
}

async function renderVoice(req, res) {
  let readyDocuments = [];
  let openSessionId = '';
  let isEmailVerified = true;

  if (mongoose.connection.readyState === 1 && req.session && req.session.adminId) {
    const [docs, openSession, user] = await Promise.all([
      Document.find({ userId: req.session.adminId, status: 'ready' })
        .sort({ createdAt: -1 })
        .select('_id originalName'),
      VoiceSession.findOne({ userId: req.session.adminId, isOpen: true }).select('sessionId'),
      authService.getAdminById(req.session.adminId).catch(() => null),
    ]);

    readyDocuments = docs.map((d) => ({
      id: String(d._id),
      name: d.originalName,
    }));
    openSessionId = openSession ? openSession.sessionId : '';
    if (user) {
      isEmailVerified = Boolean(user.isEmailVerified);
    }
  }

  return renderMain(res, {
    title: 'Voice Assistant',
    activeNav: 'voice',
    pageView: 'voice',
    extra: {
      readyDocuments,
      openSessionId,
      isEmailVerified,
      emailConfigured: defaultEmailService.isConfigured(),
      retentionDays: env.TRANSCRIPT_RETENTION_DAYS,
    },
  });
}

function renderHistory(_req, res) {
  return renderMain(res, {
    title: 'History',
    activeNav: 'history',
    pageView: 'history',
  });
}

function renderSessionDetail(req, res) {
  return renderMain(res, {
    title: 'Session detail',
    activeNav: 'history',
    pageView: 'session-detail',
    extra: {
      sessionId: req.params.id,
    },
  });
}

async function renderSettings(req, res) {
  let profile = {
    id: req.session && req.session.adminId ? req.session.adminId : '',
    name: (req.session && req.session.adminName) || 'User',
    email: (req.session && req.session.adminEmail) || '',
    role: (req.session && req.session.userRole) || 'user',
    createdAt: null,
  };

  if (mongoose.connection.readyState === 1 && req.session && req.session.adminId) {
    try {
      profile = await authService.getAdminById(req.session.adminId);
    } catch {
      // Fall back to session values if lookup fails
    }
  }

  return renderMain(res, {
    title: 'Settings',
    activeNav: 'settings',
    pageView: 'settings',
    extra: {
      profile,
      emailConfigured: defaultEmailService.isConfigured(),
      passwordUpdated: req.query.status === 'password_updated',
      profileUpdated: req.query.status === 'profile_updated',
    },
  });
}

module.exports = {
  renderLogin,
  renderRegister,
  renderForgotPassword,
  renderResetPassword,
  renderVerifyEmail,
  renderOverview,
  renderDocuments,
  renderUpload,
  renderDocumentDetail,
  renderVoice,
  renderHistory,
  renderSessionDetail,
  renderSettings,
};
