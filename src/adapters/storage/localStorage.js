'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { env } = require('../../config/env');

const SAFE_KEY_PATTERN = /^[a-f0-9-]{1,64}$/i;

function resolveStorageRoot(storageDir = env.STORAGE_DIR) {
  return path.resolve(storageDir);
}

function resolveTempDir(storageDir = env.STORAGE_DIR) {
  return path.join(resolveStorageRoot(storageDir), 'tmp');
}

function assertSafeKey(storageKey) {
  if (typeof storageKey !== 'string' || !SAFE_KEY_PATTERN.test(storageKey)) {
    throw new Error('Invalid storage key');
  }
}

function createLocalStorage(options = {}) {
  const rootDir = resolveStorageRoot(options.storageDir || env.STORAGE_DIR);
  const tempDir = path.join(rootDir, 'tmp');

  async function ensureDirs() {
    await fs.mkdir(rootDir, { recursive: true });
    await fs.mkdir(tempDir, { recursive: true });
  }

  function generateKey() {
    return crypto.randomUUID();
  }

  function getFilePath(storageKey) {
    assertSafeKey(storageKey);
    const resolved = path.resolve(rootDir, storageKey);
    if (!resolved.startsWith(`${rootDir}${path.sep}`)) {
      throw new Error('Storage path traversal blocked');
    }
    return resolved;
  }

  async function moveFromTemp(tempPath, storageKey) {
    await ensureDirs();
    const targetPath = getFilePath(storageKey);
    try {
      await fs.rename(tempPath, targetPath);
    } catch (err) {
      if (err && err.code === 'EXDEV') {
        await fs.copyFile(tempPath, targetPath);
        await fs.unlink(tempPath);
      } else {
        throw err;
      }
    }
    return targetPath;
  }

  async function storeFromTemp(tempPath, storageKey) {
    const targetPath = await moveFromTemp(tempPath, storageKey);
    return {
      provider: 'local',
      storageKey,
      filePath: targetPath,
    };
  }

  async function materializeToTemp(storageKey) {
    const filePath = getFilePath(storageKey);
    return {
      filePath,
      cleanup: async () => {},
    };
  }

  function getSignedDownloadUrl() {
    return null;
  }

  async function deleteFile(storageKey) {
    try {
      const targetPath = getFilePath(storageKey);
      await fs.unlink(targetPath);
    } catch (err) {
      if (err && err.code === 'ENOENT') {
        return;
      }
      throw err;
    }
  }

  async function deleteTempFile(tempPath) {
    if (!tempPath) {
      return;
    }
    try {
      await fs.unlink(tempPath);
    } catch (err) {
      if (err && err.code === 'ENOENT') {
        return;
      }
      throw err;
    }
  }

  return {
    provider: 'local',
    rootDir,
    tempDir,
    ensureDirs,
    generateKey,
    getFilePath,
    moveFromTemp,
    storeFromTemp,
    materializeToTemp,
    getSignedDownloadUrl,
    deleteFile,
    deleteTempFile,
  };
}

module.exports = {
  createLocalStorage,
  resolveStorageRoot,
  resolveTempDir,
};
