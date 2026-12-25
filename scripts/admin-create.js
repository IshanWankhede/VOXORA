'use strict';

const readline = require('node:readline');
const { env } = require('../src/config/env');
const { connectDb, disconnectDb } = require('../src/config/db');
const authService = require('../src/services/authService');
const logger = require('../src/utils/logger');

function prompt(rl, question) {
  return new Promise((resolve) => {
    rl.question(question, (answer) => resolve(answer));
  });
}

function promptHidden(question) {
  return new Promise((resolve) => {
    if (!process.stdin.isTTY) {
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
      rl.question(question, (answer) => {
        rl.close();
        resolve(answer);
      });
      return;
    }

    process.stdout.write(question);
    let value = '';
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.setEncoding('utf8');

    function onData(char) {
      if (char === '\r' || char === '\n' || char === '\u0004') {
        process.stdin.setRawMode(false);
        process.stdin.pause();
        process.stdin.removeListener('data', onData);
        process.stdout.write('\n');
        resolve(value);
      } else if (char === '\u0003') {
        process.stdin.setRawMode(false);
        process.stdout.write('\n');
        process.exit(1);
      } else if (char === '\u007f' || char === '\b') {
        value = value.slice(0, -1);
      } else {
        value += char;
      }
    }

    process.stdin.on('data', onData);
  });
}

async function main() {
  if (!env.MONGODB_URI) {
    throw new Error('MONGODB_URI is required to create an admin');
  }

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  let email;
  let name;
  try {
    email = (await prompt(rl, 'Admin email: ')).trim();
    name = (await prompt(rl, 'Admin name: ')).trim();
  } finally {
    rl.close();
  }

  const password = await promptHidden(`Password (min ${authService.MIN_PASSWORD_LENGTH} chars): `);

  await connectDb(env.MONGODB_URI);
  try {
    const admin = await authService.createAdmin({ email, name, password });
    logger.info({ adminId: admin.id, email: admin.email }, 'Admin account created');
  } finally {
    await disconnectDb();
  }
}

main().catch((err) => {
  logger.error(
    { err: { name: err && err.name ? err.name : 'Error', message: err && err.message ? err.message : 'Unknown error' } },
    'Failed to create admin account'
  );
  process.exit(1);
});
