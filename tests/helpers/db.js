'use strict';

const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { connectDb, disconnectDb } = require('../../src/config/db');

let mongoServer = null;

async function startTestDb() {
  if (!mongoServer) {
    mongoServer = await MongoMemoryServer.create();
  }
  const uri = mongoServer.getUri();
  await connectDb(uri, { autoIndex: true });
  return uri;
}

async function clearTestDb() {
  if (mongoose.connection.readyState !== 1) {
    return;
  }
  const collections = Object.values(mongoose.connection.collections);
  for (const collection of collections) {
    await collection.deleteMany({});
  }
}

async function stopTestDb() {
  await disconnectDb();
  if (mongoServer) {
    await mongoServer.stop();
    mongoServer = null;
  }
}

module.exports = {
  startTestDb,
  clearTestDb,
  stopTestDb,
};
