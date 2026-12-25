'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const mongoose = require('mongoose');
const VoiceSession = require('../../src/models/VoiceSession');
const sessionState = require('../../src/services/sessionState');
const { startTestDb, clearTestDb, stopTestDb } = require('../helpers/db');

test('sessionState enforces conditional transitions, room/identity checks, and idempotent close', async (t) => {
  await startTestDb();
  t.after(async () => {
    await stopTestDb();
  });
  await clearTestDb();

  const userId = new mongoose.Types.ObjectId();
  const docId = new mongoose.Types.ObjectId();
  const sessionId = crypto.randomUUID();
  const roomName = `vs_${sessionId}`;
  const identity = `u_${userId}_${sessionId}`;

  await VoiceSession.create({
    sessionId,
    userId,
    roomName,
    participantIdentity: identity,
    selectedDocumentIds: [docId],
    documentSnapshot: [{ documentId: docId, name: 'test.pdf', version: 1 }],
    status: 'pending',
    isOpen: true,
    language: 'auto',
    expiresAt: new Date(Date.now() + 86400_000),
  });

  // Wrong room rejected
  const badRoom = await sessionState.claimAgent({ sessionId, roomName: 'vs_wrong', jobId: 'job-1' });
  assert.equal(badRoom.ok, false);
  assert.equal(badRoom.code, 'ROOM_MISMATCH');

  // First claim succeeds, second fails with ALREADY_CLAIMED
  const claim1 = await sessionState.claimAgent({ sessionId, roomName, jobId: 'job-1' });
  assert.equal(claim1.ok, true);
  const claim2 = await sessionState.claimAgent({ sessionId, roomName, jobId: 'job-2' });
  assert.equal(claim2.ok, false);
  assert.equal(claim2.code, 'ALREADY_CLAIMED');

  // Wrong identity rejected on activate
  const badId = await sessionState.activateSession({ sessionId, participantIdentity: 'u_wrong' });
  assert.equal(badId.ok, false);
  assert.equal(badId.code, 'IDENTITY_MISMATCH');

  // Valid activate moves pending -> active
  const act = await sessionState.activateSession({ sessionId, participantIdentity: identity });
  assert.equal(act.ok, true);
  assert.equal(act.session.status, 'active');
  assert.ok(act.session.startedAt);

  // Close unsets isOpen; repeated close is idempotent
  const close1 = await sessionState.closeSession({ sessionId, userId, status: 'completed', endReason: 'user' });
  assert.equal(close1.ok, true);
  assert.equal(close1.alreadyClosed, false);
  assert.equal(close1.session.status, 'completed');
  assert.equal(close1.session.isOpen, undefined);

  const close2 = await sessionState.closeSession({ sessionId, userId, status: 'completed', endReason: 'user' });
  assert.equal(close2.ok, true);
  assert.equal(close2.alreadyClosed, true);
});
