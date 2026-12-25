'use strict';

const { Schema, model } = require('mongoose');

const auditLogSchema = new Schema(
  {
    actorId: {
      type: Schema.Types.ObjectId,
    },
    action: {
      type: String,
      required: true,
    },
    targetType: {
      type: String,
    },
    targetId: {
      type: String,
    },
    ip: {
      type: String,
    },
    meta: {
      type: Schema.Types.Mixed,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
  },
  {
    timestamps: true,
    strict: 'throw',
  }
);

auditLogSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
auditLogSchema.index({ actorId: 1, createdAt: -1 });

const AuditLog = model('AuditLog', auditLogSchema);

module.exports = AuditLog;
