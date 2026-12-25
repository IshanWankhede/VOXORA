'use strict';

const AuditLog = require('../models/AuditLog');
const logger = require('../utils/logger');

const AUDIT_RETENTION_DAYS = 180;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Record an audit log entry. Never throws to avoid blocking primary flows;
 * failures are logged without sensitive metadata.
 * @param {{ actorId?: unknown, action: string, targetType?: string, targetId?: string, ip?: string, meta?: Record<string, unknown> }} entry
 */
async function recordAudit(entry) {
  try {
    const expiresAt = new Date(Date.now() + AUDIT_RETENTION_DAYS * DAY_MS);
    await AuditLog.create({
      actorId: entry.actorId,
      action: entry.action,
      targetType: entry.targetType,
      targetId: entry.targetId,
      ip: entry.ip,
      meta: entry.meta,
      expiresAt,
    });
  } catch (err) {
    logger.warn(
      {
        action: entry.action,
        err: { name: err && err.name ? err.name : 'Error' },
      },
      'Failed to write audit log entry'
    );
  }
}

module.exports = {
  recordAudit,
  AUDIT_RETENTION_DAYS,
};
