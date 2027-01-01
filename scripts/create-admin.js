'use strict';

const { env } = require('../src/config/env');
const { connectDb, disconnectDb } = require('../src/config/db');
const authService = require('../src/services/authService');
const logger = require('../src/utils/logger');

/**
 * Bootstrap the initial admin account using ADMIN_NAME, ADMIN_EMAIL, and ADMIN_PASSWORD.
 * Never logs or prints the admin password or database URI.
 */
async function main() {
  const missing = [];
  if (!env.MONGODB_URI) {
    missing.push('MONGODB_URI');
  }
  if (!env.ADMIN_NAME) {
    missing.push('ADMIN_NAME');
  }
  if (!env.ADMIN_EMAIL) {
    missing.push('ADMIN_EMAIL');
  }
  if (!env.ADMIN_PASSWORD) {
    missing.push('ADMIN_PASSWORD');
  }

  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }

  await connectDb(env.MONGODB_URI);
  try {
    const result = await authService.bootstrapAdmin({
      name: env.ADMIN_NAME,
      email: env.ADMIN_EMAIL,
      password: env.ADMIN_PASSWORD,
    });

    if (!result.created) {
      logger.info(
        { adminId: result.admin.id, email: result.admin.email },
        'Admin account already exists; skipping creation'
      );
      return;
    }

    logger.info(
      { adminId: result.admin.id, email: result.admin.email, role: result.admin.role },
      'Initial admin account created'
    );
  } finally {
    await disconnectDb();
  }
}

if (require.main === module) {
  main().catch((err) => {
    logger.error(
      {
        err: {
          name: err && err.name ? err.name : 'Error',
          message: err && err.message ? err.message : 'Unknown error',
        },
      },
      'Failed to bootstrap admin account'
    );
    process.exit(1);
  });
}

module.exports = { main };
