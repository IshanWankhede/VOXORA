'use strict';

const fs = require('node:fs');
const path = require('node:path');
const mongoose = require('mongoose');
const { env } = require('../src/config/env');
const { connectDb, disconnectDb } = require('../src/config/db');
const User = require('../src/models/User');
const logger = require('../src/utils/logger');

/**
 * Safely migrate existing records from the legacy `admins` collection into `users`.
 * - Creates a local JSON backup under ./backups/
 * - Deduplicates by normalized email and _id
 * - Preserves _id, passwordHash, and role ('admin' or 'user')
 * - Never drops the `admins` collection automatically
 */
async function main() {
  if (!env.MONGODB_URI) {
    throw new Error('MONGODB_URI is required to migrate accounts');
  }

  await connectDb(env.MONGODB_URI);
  try {
    const db = mongoose.connection.db;
    const collections = await db.listCollections({ name: 'admins' }).toArray();

    if (collections.length === 0) {
      logger.info('No legacy admins collection found; nothing to migrate');
      await User.syncIndexes();
      return;
    }

    const legacyDocs = await db.collection('admins').find({}).toArray();
    if (legacyDocs.length === 0) {
      logger.info('Legacy admins collection is empty; nothing to migrate');
      await User.syncIndexes();
      return;
    }

    const backupsDir = path.resolve(__dirname, '../backups');
    fs.mkdirSync(backupsDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupPath = path.join(backupsDir, `admins-backup-${stamp}.json`);
    fs.writeFileSync(backupPath, JSON.stringify(legacyDocs, null, 2), 'utf8');

    const usersCol = db.collection('users');
    await User.syncIndexes();

    let inserted = 0;
    let skipped = 0;

    for (const doc of legacyDocs) {
      const normalizedEmail = String(doc.email || '').trim().toLowerCase();
      if (!normalizedEmail) {
        skipped++;
        continue;
      }

      const existing = await usersCol.findOne(
        { $or: [{ _id: doc._id }, { email: normalizedEmail }] },
        { projection: { _id: 1 } }
      );

      if (existing) {
        skipped++;
        continue;
      }

      const migratedDoc = {
        ...doc,
        email: normalizedEmail,
        role: doc.role === 'admin' ? 'admin' : 'user',
      };

      await usersCol.insertOne(migratedDoc);
      inserted++;
    }

    logger.info(
      {
        totalRead: legacyDocs.length,
        inserted,
        skipped,
        backupFile: path.basename(backupPath),
      },
      'Migrated accounts from admins to users without dropping admins'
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
      'Failed to migrate admins collection to users'
    );
    process.exit(1);
  });
}

module.exports = { main };
