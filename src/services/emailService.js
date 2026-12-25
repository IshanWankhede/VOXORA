'use strict';

const nodemailer = require('nodemailer');
const { env } = require('../config/env');
const logger = require('../utils/logger');
const AppError = require('../utils/AppError');

function createEmailService(options = {}) {
  const config = options.config || env;
  const provider = config.EMAIL_PROVIDER || 'disabled';

  function isConfigured() {
    return (
      provider !== 'disabled' &&
      Boolean(config.SMTP_HOST && config.SMTP_USER && config.SMTP_PASS && config.EMAIL_FROM_ADDRESS)
    );
  }

  let transporter = options.transporter || null;

  function getTransporter() {
    if (transporter) {
      return transporter;
    }
    if (!isConfigured()) {
      throw new AppError(
        'EMAIL_UNAVAILABLE',
        503,
        'Transactional email service is not configured'
      );
    }
    transporter = nodemailer.createTransport({
      host: config.SMTP_HOST,
      port: config.SMTP_PORT,
      secure: Boolean(config.SMTP_SECURE),
      auth: {
        user: config.SMTP_USER,
        pass: config.SMTP_PASS,
      },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
    });
    return transporter;
  }

  async function verifyConnection() {
    if (!isConfigured()) {
      return { ok: false, reason: 'EMAIL_PROVIDER is disabled or incomplete' };
    }
    try {
      await getTransporter().verify();
      return { ok: true };
    } catch (err) {
      logger.warn(
        {
          provider,
          host: config.SMTP_HOST,
          port: config.SMTP_PORT,
          errName: err && err.name ? err.name : 'Error',
        },
        'SMTP verification failed'
      );
      return { ok: false, reason: 'SMTP connection verification failed' };
    }
  }

  async function sendEmail({ to, subject, html, text }) {
    if (!to || typeof to !== 'string') {
      throw new AppError('VALIDATION_ERROR', 400, 'Recipient email address is required');
    }
    const tx = getTransporter();
    const fromName = config.EMAIL_FROM_NAME || 'VOXORA';
    const fromAddress = config.EMAIL_FROM_ADDRESS;
    const fromHeader = fromAddress.includes('<')
      ? fromAddress
      : `"${fromName.replace(/"/g, '')}" <${fromAddress}>`;

    try {
      const info = await tx.sendMail({
        from: fromHeader,
        to,
        subject,
        html,
        text,
      });
      const recipientDomain = to.includes('@') ? to.split('@')[1] : 'unknown';
      logger.info(
        {
          provider,
          messageId: info && info.messageId ? info.messageId : undefined,
          recipientDomain,
        },
        'Transactional email sent'
      );
      return { messageId: info && info.messageId ? info.messageId : null };
    } catch (err) {
      logger.error(
        {
          provider,
          errName: err && err.name ? err.name : 'Error',
          errCode: err && err.code ? err.code : undefined,
        },
        'Failed to send transactional email'
      );
      throw new AppError('EMAIL_DELIVERY_FAILED', 502, 'Unable to send email at this time');
    }
  }

  return {
    isConfigured,
    verifyConnection,
    sendEmail,
  };
}

const defaultEmailService = createEmailService();

module.exports = {
  createEmailService,
  defaultEmailService,
};
