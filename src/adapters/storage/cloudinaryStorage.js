'use strict';

const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const cloudinaryV2 = require('cloudinary').v2;
const { env } = require('../../config/env');
const AppError = require('../../utils/AppError');
const logger = require('../../utils/logger');

const DEFAULT_SIGNED_URL_TTL_SECONDS = 300; // 5 minutes
const SAFE_EXT_PATTERN = /^\.[a-z0-9]{1,8}$/i;

function normalizeExt(ext = '') {
  const clean = String(ext || '').trim().toLowerCase();
  return SAFE_EXT_PATTERN.test(clean) ? clean : '';
}

/**
 * Create a Cloudinary-backed private raw document storage adapter.
 * All documents (PDF, DOCX, TXT) are stored as `resource_type: 'raw'` with `type: 'private'`.
 */
function createCloudinaryStorage(options = {}) {
  const cloudName =
    options.cloudName !== undefined ? options.cloudName : env.CLOUDINARY_CLOUD_NAME;
  const apiKey = options.apiKey !== undefined ? options.apiKey : env.CLOUDINARY_API_KEY;
  const apiSecret =
    options.apiSecret !== undefined ? options.apiSecret : env.CLOUDINARY_API_SECRET;
  const folder = String(options.folder || env.CLOUDINARY_FOLDER || 'voxora/documents')
    .replace(/^\/+|\/+$/g, '');
  const tempDir = options.tempDir || path.join(os.tmpdir(), 'voxora-uploads');
  const fetchFn = options.fetchFn || globalThis.fetch;

  if (!options.client && (!cloudName || !apiKey || !apiSecret)) {
    throw new Error(
      'Cloudinary credentials (CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET) are required'
    );
  }

  const client = options.client || cloudinaryV2;
  if (!options.client) {
    client.config({
      cloud_name: cloudName,
      api_key: apiKey,
      api_secret: apiSecret,
      secure: true,
    });
  }

  async function ensureDirs() {
    await fs.mkdir(tempDir, { recursive: true });
  }

  function generateKey(ext = '') {
    const safeExt = normalizeExt(ext);
    return `${folder}/${crypto.randomUUID()}${safeExt}`;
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

  async function storeFromTemp(tempPath, storageKey) {
    try {
      const result = await client.uploader.upload(tempPath, {
        public_id: storageKey,
        resource_type: 'raw',
        type: 'private',
        overwrite: false,
        use_filename: false,
        unique_filename: false,
      });

      if (!result || !result.public_id) {
        throw new AppError('STORAGE_ERROR', 502, 'Cloudinary upload did not return a public ID');
      }

      return {
        provider: 'cloudinary',
        storageKey: result.public_id,
        cloudinary: {
          publicId: result.public_id,
          assetId: result.asset_id || undefined,
          resourceType: result.resource_type || 'raw',
          deliveryType: result.type || 'private',
          format: result.format || normalizeExt(path.extname(storageKey)).replace(/^\./, '') || undefined,
          version: typeof result.version === 'number' ? result.version : undefined,
        },
      };
    } catch (err) {
      if (err instanceof AppError) {
        throw err;
      }
      logger.error(
        {
          err: {
            name: err && err.name ? String(err.name) : 'Error',
            message: err && err.message ? String(err.message) : 'Cloudinary upload failed',
          },
          storageKey,
        },
        'Cloudinary upload failed'
      );
      throw new AppError('STORAGE_ERROR', 502, 'Failed to store uploaded document');
    } finally {
      await deleteTempFile(tempPath).catch(() => {});
    }
  }

  function getSignedDownloadUrl(storageKey, opts = {}) {
    const expiresInSeconds = Math.max(
      30,
      Math.min(3600, Number(opts.expiresInSeconds) || DEFAULT_SIGNED_URL_TTL_SECONDS)
    );
    const expiresAt = Math.floor(Date.now() / 1000) + expiresInSeconds;
    const resourceType = opts.resourceType || 'raw';
    const deliveryType = opts.deliveryType || 'private';

    const url = client.utils.private_download_url(storageKey, '', {
      resource_type: resourceType,
      type: deliveryType,
      expires_at: expiresAt,
      attachment: Boolean(opts.attachment),
    });

    return {
      url,
      expiresAt: new Date(expiresAt * 1000).toISOString(),
      expiresInSeconds,
    };
  }

  async function materializeToTemp(storageKey, opts = {}) {
    await ensureDirs();
    const { url } = getSignedDownloadUrl(storageKey, {
      expiresInSeconds: DEFAULT_SIGNED_URL_TTL_SECONDS,
      resourceType: opts.resourceType || 'raw',
      deliveryType: opts.deliveryType || 'private',
      attachment: false,
    });

    if (typeof fetchFn !== 'function') {
      throw new AppError('STORAGE_ERROR', 500, 'Fetch implementation unavailable for storage download');
    }

    const response = await fetchFn(url);
    if (!response || !response.ok) {
      throw new AppError(
        'STORAGE_ERROR',
        502,
        `Failed to retrieve document from storage (status ${response ? response.status : 'unknown'})`
      );
    }

    const arrayBuffer = await response.arrayBuffer();
    const ext = normalizeExt(path.extname(storageKey));
    const localTempPath = path.join(tempDir, `${crypto.randomUUID()}${ext}`);
    await fs.writeFile(localTempPath, Buffer.from(arrayBuffer));

    return {
      filePath: localTempPath,
      cleanup: async () => {
        await deleteTempFile(localTempPath).catch(() => {});
      },
    };
  }

  async function deleteFile(storageKey, opts = {}) {
    if (!storageKey) {
      return;
    }
    try {
      const result = await client.uploader.destroy(storageKey, {
        resource_type: opts.resourceType || 'raw',
        type: opts.deliveryType || 'private',
        invalidate: true,
      });
      if (result && result.result && result.result !== 'ok' && result.result !== 'not found') {
        throw new Error(`Unexpected Cloudinary destroy result: ${result.result}`);
      }
    } catch (err) {
      logger.error(
        {
          err: {
            name: err && err.name ? String(err.name) : 'Error',
            message: err && err.message ? String(err.message) : 'Cloudinary delete failed',
          },
          storageKey,
        },
        'Cloudinary delete failed'
      );
      throw new AppError('STORAGE_ERROR', 502, 'Failed to delete document from storage');
    }
  }

  function createSignedUploadParams({ storageKey, expiresInSeconds = DEFAULT_SIGNED_URL_TTL_SECONDS } = {}) {
    if (!storageKey || typeof storageKey !== 'string') {
      throw new AppError('VALIDATION_ERROR', 400, 'storageKey is required');
    }
    const ttl = Math.max(60, Math.min(900, Number(expiresInSeconds) || DEFAULT_SIGNED_URL_TTL_SECONDS));
    const timestamp = Math.floor(Date.now() / 1000);
    const paramsToSign = {
      overwrite: 'false',
      public_id: storageKey,
      timestamp,
      type: 'private',
    };
    const signature = client.utils.api_sign_request(paramsToSign, apiSecret);
    return {
      uploadUrl: `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/raw/upload`,
      expiresAt: new Date((timestamp + ttl) * 1000).toISOString(),
      fields: {
        api_key: apiKey,
        timestamp,
        signature,
        public_id: storageKey,
        resource_type: 'raw',
        type: 'private',
        overwrite: 'false',
      },
    };
  }

  async function verifyUploadedObject(storageKey) {
    if (!storageKey || typeof storageKey !== 'string') {
      throw new AppError('VALIDATION_ERROR', 400, 'storageKey is required');
    }
    try {
      const resource = await client.api.resource(storageKey, {
        resource_type: 'raw',
        type: 'private',
      });
      if (!resource || !resource.public_id) {
        throw new AppError('VALIDATION_ERROR', 400, 'Uploaded asset not found in storage');
      }
      if (resource.resource_type !== 'raw' || resource.type !== 'private') {
        throw new AppError('VALIDATION_ERROR', 400, 'Invalid uploaded asset type');
      }
      return {
        publicId: resource.public_id,
        assetId: resource.asset_id || undefined,
        resourceType: resource.resource_type,
        deliveryType: resource.type,
        format: resource.format || normalizeExt(path.extname(storageKey)).replace(/^\./, '') || undefined,
        version: typeof resource.version === 'number' ? resource.version : undefined,
        bytes: typeof resource.bytes === 'number' ? resource.bytes : 0,
      };
    } catch (err) {
      if (err instanceof AppError) {
        throw err;
      }
      const status = err && (err.http_code || (err.error && err.error.http_code));
      if (status === 404) {
        throw new AppError('VALIDATION_ERROR', 400, 'Uploaded asset was not found in Cloudinary');
      }
      logger.error(
        {
          err: {
            name: err && err.name ? String(err.name) : 'Error',
            message: err && err.message ? String(err.message) : 'Cloudinary verification failed',
          },
          storageKey,
        },
        'Cloudinary asset verification failed'
      );
      throw new AppError('STORAGE_ERROR', 502, 'Failed to verify uploaded document');
    }
  }

  return {
    provider: 'cloudinary',
    folder,
    tempDir,
    ensureDirs,
    generateKey,
    storeFromTemp,
    materializeToTemp,
    getSignedDownloadUrl,
    createSignedUploadParams,
    verifyUploadedObject,
    deleteFile,
    deleteTempFile,
  };
}

module.exports = {
  createCloudinaryStorage,
  DEFAULT_SIGNED_URL_TTL_SECONDS,
};
