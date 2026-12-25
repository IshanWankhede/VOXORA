'use strict';

const mongoose = require('mongoose');
const Document = require('../models/Document');
const VoiceSession = require('../models/VoiceSession');
const { getDashboardAnalytics } = require('../services/analyticsService');
const authService = require('../services/authService');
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
  });
}

function renderRegister(_req, res) {
  return res.render('layouts/auth', {
    title: 'Create account',
    pageView: 'register',
  });
}

function renderForgotPassword(_req, res) {
  return res.render('layouts/auth', {
    title: 'Forgot password',
    pageView: 'forgot-password',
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

  if (mongoose.connection.readyState === 1 && req.session && req.session.adminId) {
    analytics = await getDashboardAnalytics(req.session.adminId);
  }

  return renderMain(res, {
    title: 'Overview',
    activeNav: 'overview',
    pageView: 'overview',
    extra: {
      analytics,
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

  if (mongoose.connection.readyState === 1 && req.session && req.session.adminId) {
    const [docs, openSession] = await Promise.all([
      Document.find({ userId: req.session.adminId, status: 'ready' })
        .sort({ createdAt: -1 })
        .select('_id originalName'),
      VoiceSession.findOne({ userId: req.session.adminId, isOpen: true }).select('sessionId'),
    ]);

    readyDocuments = docs.map((d) => ({
      id: String(d._id),
      name: d.originalName,
    }));
    openSessionId = openSession ? openSession.sessionId : '';
  }

  return renderMain(res, {
    title: 'Voice Assistant',
    activeNav: 'voice',
    pageView: 'voice',
    extra: {
      readyDocuments,
      openSessionId,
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
      passwordUpdated: req.query.status === 'password_updated',
      profileUpdated: req.query.status === 'profile_updated',
    },
  });
}

module.exports = {
  renderLogin,
  renderRegister,
  renderForgotPassword,
  renderOverview,
  renderDocuments,
  renderUpload,
  renderDocumentDetail,
  renderVoice,
  renderHistory,
  renderSessionDetail,
  renderSettings,
};
