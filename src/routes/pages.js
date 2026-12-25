'use strict';

const express = require('express');
const { z } = require('zod');
const pageController = require('../controllers/pageController');
const authController = require('../controllers/authController');
const { requireAuthPage, requireGuestPage } = require('../middleware/requireAuth');
const { attachCsrfToken, csrfProtection } = require('../middleware/csrf');
const validate = require('../middleware/validate');
const asyncHandler = require('../utils/asyncHandler');

const profileSchema = z.object({
  name: z.string().trim().min(1).max(80),
  _csrf: z.string().optional(),
});

const passwordChangeSchema = z.object({
  current: z.string().min(1).max(200),
  new: z.string().min(12).max(200),
  confirm: z.string().max(200).optional(),
  _csrf: z.string().optional(),
});

const router = express.Router();

router.get('/login', requireGuestPage, attachCsrfToken, pageController.renderLogin);
router.get('/register', requireGuestPage, attachCsrfToken, pageController.renderRegister);
router.get('/forgot-password', requireGuestPage, attachCsrfToken, pageController.renderForgotPassword);
router.get('/reset-password', requireGuestPage, attachCsrfToken, pageController.renderResetPassword);
router.get('/verify-email', attachCsrfToken, asyncHandler(pageController.renderVerifyEmail));

router.get('/', requireAuthPage, attachCsrfToken, asyncHandler(pageController.renderOverview));
router.get('/documents', requireAuthPage, attachCsrfToken, pageController.renderDocuments);
router.get('/documents/upload', requireAuthPage, attachCsrfToken, pageController.renderUpload);
router.get('/documents/:id', requireAuthPage, attachCsrfToken, pageController.renderDocumentDetail);
router.get('/voice', requireAuthPage, attachCsrfToken, asyncHandler(pageController.renderVoice));
router.get('/history', requireAuthPage, attachCsrfToken, pageController.renderHistory);
router.get('/history/:id', requireAuthPage, attachCsrfToken, pageController.renderSessionDetail);
router.get('/settings', requireAuthPage, attachCsrfToken, asyncHandler(pageController.renderSettings));

router.post(
  '/settings/profile',
  requireAuthPage,
  csrfProtection,
  validate(profileSchema),
  asyncHandler(authController.updateProfileForm)
);

router.post(
  '/settings/password',
  requireAuthPage,
  csrfProtection,
  validate(passwordChangeSchema),
  asyncHandler(authController.changePassword)
);

module.exports = router;
