'use strict';

const { isRedisConfigured, checkRedisHealth } = require('../src/config/redis');
const logger = require('../src/utils/logger');

async function main() {
  if (!isRedisConfigured()) {
    throw new Error('UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are required');
  }

  const health = await checkRedisHealth();
  if (health.status !== 'up') {
    throw new Error(`Upstash Redis health check returned status: ${health.status}`);
  }

  logger.info({ status: health.status }, 'Upstash Redis health check passed');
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
      'Upstash Redis health check failed'
    );
    process.exit(1);
  });
}

module.exports = { main };
