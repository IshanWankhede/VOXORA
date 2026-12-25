'use strict';

const { env } = require('../src/config/env');
const { connectDb, disconnectDb } = require('../src/config/db');
const { createGroundedAnswerService } = require('../src/services/groundedAnswerService');
const logger = require('../src/utils/logger');

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token.startsWith('--')) {
      const key = token.slice(2);
      const val = argv[i + 1];
      if (val !== undefined && !val.startsWith('--')) {
        args[key] = val;
        i += 1;
      } else {
        args[key] = true;
      }
    }
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const userId = args.user;
  const docsArg = args.docs;
  const query = args.query;
  const language = args.lang || 'en-IN';

  if (!userId || !docsArg || !query) {
    throw new Error('Usage: node scripts/ask.js --user <adminId> --docs <id1,id2> --query "<question>" [--lang en-IN|hi-IN|mr-IN]');
  }

  const documentIds = String(docsArg)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  await connectDb(env.MONGODB_URI);
  try {
    const service = createGroundedAnswerService();
    const result = await service.answer({
      userId,
      documentIds,
      query,
      language,
    });
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } finally {
    await disconnectDb();
  }
}

main().catch((err) => {
  logger.error(
    { err: { name: err && err.name ? err.name : 'Error', message: err && err.message ? err.message : 'Unknown error' } },
    'ask CLI failed'
  );
  process.exit(1);
});
