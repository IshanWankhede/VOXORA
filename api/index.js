'use strict';

const { env } = require('../src/config/env');
const { connectDb } = require('../src/config/db');
const { createApp } = require('../src/app');

let cachedApp = null;

async function handler(req, res) {
  await connectDb(env.MONGODB_URI);
  if (!cachedApp) {
    cachedApp = createApp();
  }
  return cachedApp(req, res);
}

module.exports = handler;
