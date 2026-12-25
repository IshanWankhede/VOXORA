'use strict';

const express = require('express');
const { z } = require('zod');
const pageController = require('../controllers/pageController');
const authController = require('../controllers/authController');
const { requireAuthPage } = require('../middleware/requireAuth');
const { attachCsrfToken, csrfProtection } = require('../middleware/csrf');
const validate = require('../middleware/validate');
const asyncHandler = require('../utils/asyncHandler');

const passwordChangeSchema = z.object({
  current: z.string().min(1).max(200),
  new: z.string().min(12).max(200),
  _csrf: z.string().optional(),
});

const router = express.Router();

router.get('/login', attachCsrfToken, pageController.renderLogin);

router.get('/', requireAuthPage, attachCsrfToken, asyncHandler(pageController.renderOverview));
router.get('/documents', requireAuthPage, attachCsrfToken, pageController.renderDocuments);
router.get('/documents/upload', requireAuthPage, attachCsrfToken, pageController.renderUpload);
router.get('/documents/:id', requireAuthPage, attachCsrfToken, pageController.renderDocumentDetail);
router.get('/voice', requireAuthPage, attachCsrfToken, asyncHandler(pageController.renderVoice));
router.get('/history', requireAuthPage, attachCsrfToken, pageController.renderHistory);
router.get('/history/:id', requireAuthPage, attachCsrfToken, pageController.renderSessionDetail);
router.get('/settings', requireAuthPage, attachCsrfToken, pageController.renderSettings);

router.post(
  '/settings/password',
  requireAuthPage,
  csrfProtection,
  validate(passwordChangeSchema),
  asyncHandler(authController.changePassword)
);

module.exports = router;
