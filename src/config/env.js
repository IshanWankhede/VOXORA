'use strict';

const dotenv = require('dotenv');
const { z } = require('zod');

dotenv.config({ quiet: true });

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PROCESS_ROLE: z.enum(['all', 'web', 'worker', 'agent']).default('all'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    APP_BASE_URL: z.url().default('http://localhost:3000'),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .optional(),
    MONGODB_URI: z.preprocess(
      (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
      z
        .string()
        .refine(
          (val) => val.startsWith('mongodb://') || val.startsWith('mongodb+srv://'),
          'Must be a MongoDB connection URI'
        )
        .optional()
    ),
    SESSION_SECRET: z.preprocess(
      (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
      z.string().min(16).optional()
    ),
    JWT_ACCESS_SECRET: z.preprocess(
      (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
      z.string().min(16).optional()
    ),
    JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
    JWT_REFRESH_TTL_SECONDS: z.coerce.number().int().min(300).max(90 * 86400).default(604800),
    ADMIN_NAME: z.preprocess(
      (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
      z.string().min(1).max(80).optional()
    ),
    ADMIN_EMAIL: z.preprocess(
      (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
      z.string().trim().pipe(z.email().max(254)).optional()
    ),
    ADMIN_PASSWORD: z.preprocess(
      (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
      z.string().min(12).max(200).optional()
    ),
    UPSTASH_REDIS_REST_URL: z.preprocess(
      (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
      z.url().optional()
    ),
    UPSTASH_REDIS_REST_TOKEN: z.preprocess(
      (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
      z.string().min(1).optional()
    ),
    STORAGE_PROVIDER: z.enum(['local', 'cloudinary']).default('local'),
    ENABLE_EMBEDDED_WORKERS: z.preprocess(
      (value) => (value === undefined || value === '' ? undefined : value === true || value === 'true'),
      z.boolean().optional()
    ),
    STORAGE_DIR: z.string().min(1).default('./storage'),
    CLOUDINARY_CLOUD_NAME: z.preprocess(
      (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
      z.string().min(1).optional()
    ),
    CLOUDINARY_API_KEY: z.preprocess(
      (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
      z.string().min(1).optional()
    ),
    CLOUDINARY_API_SECRET: z.preprocess(
      (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
      z.string().min(1).optional()
    ),
    CLOUDINARY_FOLDER: z.string().min(1).default('voxora/documents'),
    MAX_UPLOAD_BYTES: z.coerce.number().int().min(1).max(50 * 1024 * 1024).default(10485760),
    MAX_PDF_BYTES: z.coerce.number().int().min(1).max(50 * 1024 * 1024).default(10485760),
    MAX_DOCX_BYTES: z.coerce.number().int().min(1).max(50 * 1024 * 1024).default(10485760),
    MAX_TXT_BYTES: z.coerce.number().int().min(1).max(50 * 1024 * 1024).default(2097152),
    MAX_PDF_PAGES: z.coerce.number().int().min(1).max(5000).default(500),
    MAX_EXTRACTED_CHARS: z.coerce.number().int().min(1000).max(20000000).default(2000000),
    EMBEDDING_PROVIDER: z.enum(['mock', 'gemini']).default('mock'),
    EMBEDDING_DIMS: z.coerce.number().int().min(1).max(4096).default(768),
    GEMINI_API_KEY: z.preprocess(
      (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
      z.string().min(1).optional()
    ),
    GEMINI_EMBEDDING_MODEL: z.string().min(1).default('gemini-embedding-2'),
    LLM_PROVIDER: z.enum(['mock', 'gemini']).default('mock'),
    GEMINI_LLM_MODEL: z.preprocess(
      (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
      z.string().min(1).optional()
    ),
    VECTOR_STORE: z.enum(['memory', 'atlas']).default('memory'),
    RETRIEVAL_MIN_SCORE: z.coerce.number().min(0).max(1).default(0.65),
    LIVEKIT_URL: z.preprocess(
      (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
      z.string().min(1).optional()
    ),
    LIVEKIT_API_KEY: z.preprocess(
      (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
      z.string().min(1).optional()
    ),
    LIVEKIT_API_SECRET: z.preprocess(
      (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
      z.string().min(1).optional()
    ),
    AGENT_NAME: z.string().min(1).default('VOXORA-agent'),
    INTERNAL_API_TOKEN: z.preprocess(
      (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
      z.string().min(32).optional()
    ),
    WEB_INTERNAL_URL: z.url().default('http://localhost:3000'),
    STT_PROVIDER: z.enum(['mock', 'sarvam']).default('mock'),
    TTS_PROVIDER: z.enum(['mock', 'sarvam']).default('mock'),
    SARVAM_API_KEY: z.preprocess(
      (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
      z.string().min(1).optional()
    ),
    DEFAULT_LANGUAGE: z.enum(['en-IN', 'hi-IN', 'mr-IN']).default('en-IN'),
    TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(600),
    MAX_SESSION_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
    IDLE_TIMEOUT_SECONDS: z.coerce.number().int().min(30).max(600).default(120),
    TRANSCRIPT_RETENTION_DAYS: z.coerce.number().int().min(1).max(365).default(30),
    MAX_JOBS_PER_RUN: z.coerce.number().int().min(1).max(100).default(10),
    MAX_RUN_DURATION_MS: z.coerce.number().int().min(1000).max(600000).default(240000),
    GITHUB_ACTIONS_TOKEN: z.preprocess(
      (value) =>
        typeof value === 'string' ? (value.trim() === '' ? undefined : value.trim()) : value,
      z.string().min(1).optional()
    ),
    GITHUB_REPOSITORY: z.string().trim().min(1).default('IshanWankhede/VOXORA'),
    GITHUB_INGEST_WORKFLOW: z.string().trim().min(1).default('ingest-worker.yml'),
    GITHUB_INGEST_REF: z.string().trim().min(1).default('main'),
    EMAIL_PROVIDER: z.enum(['disabled', 'brevo', 'smtp']).default('disabled'),
    SMTP_HOST: z.preprocess(
      (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
      z.string().min(1).default('smtp-relay.brevo.com')
    ),
    SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
    SMTP_SECURE: z
      .preprocess((value) => value === true || value === 'true', z.boolean())
      .default(false),
    SMTP_USER: z.preprocess(
      (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
      z.string().min(1).optional()
    ),
    SMTP_PASS: z.preprocess(
      (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
      z.string().min(1).optional()
    ),
    EMAIL_FROM_NAME: z.string().trim().min(1).default('VOXORA'),
    EMAIL_FROM_ADDRESS: z.preprocess(
      (value) =>
        typeof value === 'string' ? (value.trim() === '' ? undefined : value.trim()) : value,
      z
        .string()
        .refine((val) => {
          const parts = val.split('@');
          return parts.length === 2 && parts[0].length > 0 && parts[1].includes('.');
        }, 'Must be a valid email address')
        .optional()
    ),
  })
  .superRefine((data, ctx) => {
    const role = data.PROCESS_ROLE || 'all';
    const isProd = data.NODE_ENV === 'production';
    const needsDb = role === 'all' || role === 'web' || role === 'worker';
    const needsAuth = role === 'all' || role === 'web';
    const needsEmbedding = role === 'all' || role === 'web' || role === 'worker';
    const needsStorage = role === 'all' || role === 'web' || role === 'worker';
    const needsVoiceProviders = role === 'all' || role === 'agent';

    if (isProd && needsDb && !data.MONGODB_URI) {
      ctx.addIssue({
        code: 'custom',
        path: ['MONGODB_URI'],
        message: 'MONGODB_URI is required in production',
      });
    }
    if (isProd && needsAuth && !data.JWT_ACCESS_SECRET && !data.SESSION_SECRET) {
      ctx.addIssue({
        code: 'custom',
        path: ['JWT_ACCESS_SECRET'],
        message: 'JWT_ACCESS_SECRET is required in production',
      });
    }
    if (isProd && needsEmbedding && data.EMBEDDING_PROVIDER === 'mock') {
      ctx.addIssue({
        code: 'custom',
        path: ['EMBEDDING_PROVIDER'],
        message: 'Mock embedding provider is not allowed in production',
      });
    }
    if (isProd && needsVoiceProviders && data.LLM_PROVIDER === 'mock') {
      ctx.addIssue({
        code: 'custom',
        path: ['LLM_PROVIDER'],
        message: 'Mock LLM provider is not allowed in production',
      });
    }
    if (
      isProd &&
      (needsAuth || needsVoiceProviders) &&
      (data.LIVEKIT_API_KEY === 'devkey' || data.LIVEKIT_API_SECRET === 'secret')
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['LIVEKIT_API_KEY'],
        message: 'LiveKit dev keys are not allowed in production',
      });
    }
    if (
      ((needsEmbedding && data.EMBEDDING_PROVIDER === 'gemini') ||
        (needsVoiceProviders && data.LLM_PROVIDER === 'gemini')) &&
      !data.GEMINI_API_KEY
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['GEMINI_API_KEY'],
        message: 'GEMINI_API_KEY is required when a Gemini provider is selected',
      });
    }
    if (
      needsVoiceProviders &&
      (data.STT_PROVIDER === 'sarvam' || data.TTS_PROVIDER === 'sarvam') &&
      !data.SARVAM_API_KEY
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['SARVAM_API_KEY'],
        message: 'SARVAM_API_KEY is required when Sarvam provider is selected',
      });
    }
    if (isProd && needsVoiceProviders && data.STT_PROVIDER === 'mock') {
      ctx.addIssue({
        code: 'custom',
        path: ['STT_PROVIDER'],
        message: 'Mock STT provider is not allowed in production',
      });
    }
    if (isProd && needsVoiceProviders && data.TTS_PROVIDER === 'mock') {
      ctx.addIssue({
        code: 'custom',
        path: ['TTS_PROVIDER'],
        message: 'Mock TTS provider is not allowed in production',
      });
    }
    if (needsVoiceProviders && data.LLM_PROVIDER === 'gemini' && !data.GEMINI_LLM_MODEL) {
      ctx.addIssue({
        code: 'custom',
        path: ['GEMINI_LLM_MODEL'],
        message: 'GEMINI_LLM_MODEL is required when LLM_PROVIDER is gemini',
      });
    }
    if (needsAuth && data.EMAIL_PROVIDER !== 'disabled') {
      if (!data.SMTP_USER) {
        ctx.addIssue({
          code: 'custom',
          path: ['SMTP_USER'],
          message: 'SMTP_USER is required when EMAIL_PROVIDER is enabled',
        });
      }
      if (!data.SMTP_PASS) {
        ctx.addIssue({
          code: 'custom',
          path: ['SMTP_PASS'],
          message: 'SMTP_PASS is required when EMAIL_PROVIDER is enabled',
        });
      }
      if (!data.EMAIL_FROM_ADDRESS) {
        ctx.addIssue({
          code: 'custom',
          path: ['EMAIL_FROM_ADDRESS'],
          message: 'EMAIL_FROM_ADDRESS is required when EMAIL_PROVIDER is enabled',
        });
      }
    }
    if (isProd && needsStorage && data.STORAGE_PROVIDER !== 'cloudinary') {
      ctx.addIssue({
        code: 'custom',
        path: ['STORAGE_PROVIDER'],
        message: 'STORAGE_PROVIDER must be cloudinary in production',
      });
    }
    if (needsStorage && data.STORAGE_PROVIDER === 'cloudinary') {
      if (!data.CLOUDINARY_CLOUD_NAME) {
        ctx.addIssue({
          code: 'custom',
          path: ['CLOUDINARY_CLOUD_NAME'],
          message: 'CLOUDINARY_CLOUD_NAME is required when STORAGE_PROVIDER is cloudinary',
        });
      }
      if (!data.CLOUDINARY_API_KEY) {
        ctx.addIssue({
          code: 'custom',
          path: ['CLOUDINARY_API_KEY'],
          message: 'CLOUDINARY_API_KEY is required when STORAGE_PROVIDER is cloudinary',
        });
      }
      if (!data.CLOUDINARY_API_SECRET) {
        ctx.addIssue({
          code: 'custom',
          path: ['CLOUDINARY_API_SECRET'],
          message: 'CLOUDINARY_API_SECRET is required when STORAGE_PROVIDER is cloudinary',
        });
      }
    }
    if (Boolean(data.UPSTASH_REDIS_REST_URL) !== Boolean(data.UPSTASH_REDIS_REST_TOKEN)) {
      ctx.addIssue({
        code: 'custom',
        path: [data.UPSTASH_REDIS_REST_URL ? 'UPSTASH_REDIS_REST_TOKEN' : 'UPSTASH_REDIS_REST_URL'],
        message: 'UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN must both be set',
      });
    }
  });

/**
 * Validate environment variables using Zod without leaking input values in errors.
 * @param {NodeJS.ProcessEnv | Record<string, string | undefined>} [sourceEnv]
 */
function loadConfig(sourceEnv = process.env) {
  const result = envSchema.safeParse(sourceEnv);

  if (!result.success) {
    const fields = [...new Set(result.error.issues.map((issue) => issue.path.join('.') || 'unknown'))];
    const message = `Invalid environment configuration for: ${fields.join(', ')}`;
    throw new Error(message);
  }

  const parsed = result.data;
  const resolvedLogLevel = parsed.LOG_LEVEL || (parsed.NODE_ENV === 'test' ? 'silent' : 'info');

  return Object.freeze({
    NODE_ENV: parsed.NODE_ENV,
    PROCESS_ROLE: parsed.PROCESS_ROLE,
    IS_TEST_RUNNER: Boolean(process.env.NODE_TEST_CONTEXT),
    PORT: parsed.PORT,
    APP_BASE_URL: parsed.APP_BASE_URL,
    LOG_LEVEL: resolvedLogLevel,
    MONGODB_URI: parsed.MONGODB_URI,
    SESSION_SECRET: parsed.SESSION_SECRET,
    JWT_ACCESS_SECRET: parsed.JWT_ACCESS_SECRET,
    JWT_ACCESS_TTL_SECONDS: parsed.JWT_ACCESS_TTL_SECONDS,
    JWT_REFRESH_TTL_SECONDS: parsed.JWT_REFRESH_TTL_SECONDS,
    ADMIN_NAME: parsed.ADMIN_NAME,
    ADMIN_EMAIL: parsed.ADMIN_EMAIL,
    ADMIN_PASSWORD: parsed.ADMIN_PASSWORD,
    UPSTASH_REDIS_REST_URL: parsed.UPSTASH_REDIS_REST_URL,
    UPSTASH_REDIS_REST_TOKEN: parsed.UPSTASH_REDIS_REST_TOKEN,
    STORAGE_PROVIDER: parsed.STORAGE_PROVIDER,
    ENABLE_EMBEDDED_WORKERS:
      typeof parsed.ENABLE_EMBEDDED_WORKERS === 'boolean'
        ? parsed.ENABLE_EMBEDDED_WORKERS
        : parsed.NODE_ENV !== 'production',
    STORAGE_DIR: parsed.STORAGE_DIR,
    CLOUDINARY_CLOUD_NAME: parsed.CLOUDINARY_CLOUD_NAME,
    CLOUDINARY_API_KEY: parsed.CLOUDINARY_API_KEY,
    CLOUDINARY_API_SECRET: parsed.CLOUDINARY_API_SECRET,
    CLOUDINARY_FOLDER: parsed.CLOUDINARY_FOLDER,
    MAX_UPLOAD_BYTES: parsed.MAX_UPLOAD_BYTES,
    MAX_PDF_BYTES: parsed.MAX_PDF_BYTES,
    MAX_DOCX_BYTES: parsed.MAX_DOCX_BYTES,
    MAX_TXT_BYTES: parsed.MAX_TXT_BYTES,
    MAX_PDF_PAGES: parsed.MAX_PDF_PAGES,
    MAX_EXTRACTED_CHARS: parsed.MAX_EXTRACTED_CHARS,
    EMBEDDING_PROVIDER: parsed.EMBEDDING_PROVIDER,
    EMBEDDING_DIMS: parsed.EMBEDDING_DIMS,
    GEMINI_API_KEY: parsed.GEMINI_API_KEY,
    GEMINI_EMBEDDING_MODEL: parsed.GEMINI_EMBEDDING_MODEL,
    LLM_PROVIDER: parsed.LLM_PROVIDER,
    GEMINI_LLM_MODEL: parsed.GEMINI_LLM_MODEL,
    VECTOR_STORE: parsed.VECTOR_STORE,
    RETRIEVAL_MIN_SCORE: parsed.RETRIEVAL_MIN_SCORE,
    LIVEKIT_URL: parsed.LIVEKIT_URL,
    LIVEKIT_API_KEY: parsed.LIVEKIT_API_KEY,
    LIVEKIT_API_SECRET: parsed.LIVEKIT_API_SECRET,
    AGENT_NAME: parsed.AGENT_NAME,
    INTERNAL_API_TOKEN: parsed.INTERNAL_API_TOKEN,
    WEB_INTERNAL_URL: parsed.WEB_INTERNAL_URL,
    STT_PROVIDER: parsed.STT_PROVIDER,
    TTS_PROVIDER: parsed.TTS_PROVIDER,
    SARVAM_API_KEY: parsed.SARVAM_API_KEY,
    DEFAULT_LANGUAGE: parsed.DEFAULT_LANGUAGE,
    TOKEN_TTL_SECONDS: parsed.TOKEN_TTL_SECONDS,
    MAX_SESSION_SECONDS: parsed.MAX_SESSION_SECONDS,
    IDLE_TIMEOUT_SECONDS: parsed.IDLE_TIMEOUT_SECONDS,
    TRANSCRIPT_RETENTION_DAYS: parsed.TRANSCRIPT_RETENTION_DAYS,
    MAX_JOBS_PER_RUN: parsed.MAX_JOBS_PER_RUN,
    MAX_RUN_DURATION_MS: parsed.MAX_RUN_DURATION_MS,
    GITHUB_ACTIONS_TOKEN: parsed.GITHUB_ACTIONS_TOKEN,
    GITHUB_REPOSITORY: parsed.GITHUB_REPOSITORY,
    GITHUB_INGEST_WORKFLOW: parsed.GITHUB_INGEST_WORKFLOW,
    GITHUB_INGEST_REF: parsed.GITHUB_INGEST_REF,
    EMAIL_PROVIDER: parsed.EMAIL_PROVIDER,
    SMTP_HOST: parsed.SMTP_HOST,
    SMTP_PORT: parsed.SMTP_PORT,
    SMTP_SECURE: parsed.SMTP_SECURE,
    SMTP_USER: parsed.SMTP_USER,
    SMTP_PASS: parsed.SMTP_PASS,
    EMAIL_FROM_NAME: parsed.EMAIL_FROM_NAME,
    EMAIL_FROM_ADDRESS: parsed.EMAIL_FROM_ADDRESS,
  });
}

function assertAgentEnv(config = env) {
  const missing = [];
  if (!config.LIVEKIT_URL) {
    missing.push('LIVEKIT_URL');
  }
  if (!config.LIVEKIT_API_KEY) {
    missing.push('LIVEKIT_API_KEY');
  }
  if (!config.LIVEKIT_API_SECRET) {
    missing.push('LIVEKIT_API_SECRET');
  }
  if (!config.INTERNAL_API_TOKEN) {
    missing.push('INTERNAL_API_TOKEN');
  }
  if (missing.length > 0) {
    throw new Error(`Missing required agent environment variables: ${missing.join(', ')}`);
  }
}

const env = loadConfig(process.env);

module.exports = { env, loadConfig, assertAgentEnv };
