'use strict';

const { env } = require('../../config/env');
const { createLocalStorage } = require('./localStorage');
const { createCloudinaryStorage } = require('./cloudinaryStorage');

/**
 * Select the configured document storage adapter ('local' or 'cloudinary').
 */
function createStorage(options = {}) {
  const provider = options.provider || env.STORAGE_PROVIDER;
  if (env.NODE_ENV === 'production' && provider !== 'cloudinary') {
    throw new Error('Production requires STORAGE_PROVIDER=cloudinary (local storage is disabled)');
  }
  if (provider === 'cloudinary') {
    return createCloudinaryStorage(options);
  }
  return createLocalStorage({ storageDir: options.storageDir });
}

module.exports = {
  createStorage,
  createLocalStorage,
  createCloudinaryStorage,
};
