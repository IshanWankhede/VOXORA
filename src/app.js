'use strict';

const path = require('node:path');
const express = require('express');
const helmet = require('helmet');
const requestId = require('./middleware/requestId');
const notFound = require('./middleware/notFound');
const errorHandler = require('./middleware/errorHandler');
const createRoutes = require('./routes');
const createWebhooksRouter = require('./routes/webhooks');
const { env } = require('./config/env');
const logger = require('./utils/logger');

const PUBLIC_DIR = path.resolve(__dirname, '../public');
const VIEWS_DIR = path.resolve(__dirname, './views');
const LIVEKIT_CLIENT_UMD = path.resolve(
  __dirname,
  '../node_modules/livekit-client/dist/livekit-client.umd.js'
);
const THREE_MODULE_MIN = path.resolve(
  __dirname,
  '../node_modules/three/build/three.module.min.js'
);
const GSAP_MIN = path.resolve(
  __dirname,
  '../node_modules/gsap/dist/gsap.min.js'
);
const GSAP_SCROLL_TRIGGER = path.resolve(
  __dirname,
  '../node_modules/gsap/dist/ScrollTrigger.min.js'
);
const LENIS_MIN = path.resolve(
  __dirname,
  '../node_modules/lenis/dist/lenis.min.js'
);

function buildConnectSrc(storageProvider = env.STORAGE_PROVIDER) {
  const sources = ["'self'"];
  if (env.LIVEKIT_URL) {
    try {
      const parsed = new URL(env.LIVEKIT_URL);
      sources.push(parsed.origin);
    } catch {
      // Ignore malformed URL in non-voice contexts
    }
  }
  if (storageProvider === 'cloudinary') {
    sources.push('https://api.cloudinary.com');
  }
  return sources;
}

/**
 * Build and configure the Express application without calling listen().
 * @param {{
 *   mountRoutes?: (app: import('express').Express) => void,
 *   sessionStore?: import('express-session').Store,
 *   sessionMiddleware?: import('express').RequestHandler,
 *   sessionSecret?: string,
 *   auth?: { loginRateLimiter?: import('express').RequestHandler }
 * }} [options]
 */
function createApp(options = {}) {
  const app = express();

  if (env.NODE_ENV === 'production') {
    app.set('trust proxy', 1);
  }

  app.set('view engine', 'ejs');
  app.set('views', VIEWS_DIR);
  app.disable('x-powered-by');

  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: false,
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'"],
          imgSrc: ["'self'", 'data:'],
          fontSrc: ["'self'"],
          connectSrc: buildConnectSrc(options.storageProvider),
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
          frameAncestors: ["'none'"],
        },
      },
    })
  );
  app.use((_req, res, next) => {
    res.setHeader('Permissions-Policy', 'microphone=(self)');
    next();
  });

  app.use(requestId);

  app.use((req, res, next) => {
    const startNs = process.hrtime.bigint();
    res.on('finish', () => {
      const durationMs = Number(process.hrtime.bigint() - startNs) / 1e6;
      logger.info(
        {
          requestId: req.id,
          method: req.method,
          path: req.path,
          statusCode: res.statusCode,
          durationMs: Math.round(durationMs * 100) / 100,
        },
        'HTTP request completed'
      );
    });
    next();
  });

  app.use(express.static(PUBLIC_DIR));
  app.get('/vendor/livekit-client.umd.js', (_req, res) => {
    res.sendFile(LIVEKIT_CLIENT_UMD);
  });
  app.get('/vendor/three.module.min.js', (_req, res) => {
    res.type('application/javascript').sendFile(THREE_MODULE_MIN);
  });
  app.get('/vendor/gsap.min.js', (_req, res) => {
    res.sendFile(GSAP_MIN);
  });
  app.get('/vendor/ScrollTrigger.min.js', (_req, res) => {
    res.sendFile(GSAP_SCROLL_TRIGGER);
  });
  app.get('/vendor/lenis.min.js', (_req, res) => {
    res.sendFile(LENIS_MIN);
  });

  // Mount raw-body LiveKit webhook BEFORE express.json()
  app.use('/webhooks', createWebhooksRouter(options.webhooks));

  app.use(express.json({ limit: '100kb' }));
  app.use(express.urlencoded({ extended: false, limit: '100kb' }));

  if (options.sessionMiddleware) {
    app.use(options.sessionMiddleware);
  }

  app.use(
    createRoutes({
      auth: options.auth,
      documents: options.documents,
      knowledge: options.knowledge,
      sessions: options.sessions,
      internal: options.internal,
    })
  );

  if (typeof options.mountRoutes === 'function') {
    options.mountRoutes(app);
  }

  app.use(notFound);
  app.use(errorHandler);

  return app;
}

module.exports = { createApp };
