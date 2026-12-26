import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { MongoMemoryServer } from 'mongodb-memory-server-core';
import { MongoClient, ObjectId, Long, Decimal128, Binary, Int32, Double, Timestamp, MinKey, MaxKey, BSON } from 'mongodb';
import { assertDifferentDatabases, copyDatabase, hidePassword, verifyDatabases } from '../../../scripts/lib/mongoCopy.mjs';

// The tool that moves the database from Atlas to the server's own MongoDB must lose nothing and must PROVE it lost nothing. These
// tests run it between two real databases holding the kinds of data the app stores - photos as binary, encrypted chat text,
// dates, ids, big numbers - and check that one changed byte anywhere is caught.

let a; let b;
let ca; let cb;
let src; let dst;

before(async () => {
  a = await MongoMemoryServer.create({ instance: { launchTimeout: 60000 } });
  b = await MongoMemoryServer.create({ instance: { launchTimeout: 60000 } });
  ca = await MongoClient.connect(a.getUri());
  cb = await MongoClient.connect(b.getUri());
  src = ca.db('old');
  dst = cb.db('new');
});
after(async () => {
  await Promise.all([ca?.close(), cb?.close()]);
  await Promise.all([a?.stop(), b?.stop()]);
});

const seed = async ({ messages = 3200, huge = true } = {}) => {
  await src.dropDatabase();
  const photo = crypto.randomBytes(900 * 1024); // a stored photo
  const users = src.collection('users');
  await users.createIndex({ email: 1 }, { unique: true, name: 'email_1' });
  await users.createIndex({ phone: 1 }, { sparse: true, name: 'phone_1' });
  await users.createIndex({ role: 1, createdAt: -1 }, { name: 'role_1_createdAt_-1' });
  await users.createIndex({ active: 1 }, { partialFilterExpression: { active: true }, name: 'active_partial' });
  await users.createIndex({ name: 'text', notes: 'text' }, { weights: { name: 5, notes: 1 }, name: 'name_text_notes_text' });
  await users.createIndex({ seenAt: 1 }, { expireAfterSeconds: 3600, name: 'seenAt_ttl' });
  await users.insertMany([
    { _id: new ObjectId(), email: 'a@x.in', name: 'Asha Rao', password: '$2a$10$abcdefghijklmnopqrstuv', role: 'Sales', createdAt: new Date('2026-01-02T03:04:05.678Z'), active: true, notes: 'likes Goa', seenAt: new Date() },
    { _id: new ObjectId(), email: 'b@x.in', name: 'Raj Shah', role: 'Ops', createdAt: new Date('2025-12-31T23:59:59.999Z'), active: false, phone: '9876543210' }
  ]);
  const media = src.collection('media');
  await media.createIndex({ token: 1 }, { unique: true, name: 'token_1' });
  await media.insertMany([
    { token: 'photo-big', data: photo, thumb: crypto.randomBytes(12000), mime: 'image/jpeg', size: photo.length },
    { token: 'photo-small', data: Buffer.from([0xff, 0xd8, 0xff, 0xd9]), thumb: null, mime: 'image/jpeg', size: 4 },
    { token: 'photo-sub', data: new Binary(Buffer.from('xyz'), 4), mime: 'image/png', size: 3 }
  ]);
  await src.collection('messages').insertMany(
    Array.from({ length: messages }, (_, i) => ({ _id: new ObjectId(), thread: new ObjectId('64b7f0c8a1b2c3d4e5f60718'), n: i, ciphertext: crypto.randomBytes(48).toString('base64'), iv: crypto.randomBytes(12).toString('hex'), readBy: [{ user: new ObjectId(), at: new Date(1700000000000 + i) }], deletedAt: i % 7 ? null : new Date(1700000000000) }))
  );
  await src.collection('numbers').insertMany([
    { _id: 'long', big: Long.fromString('9223372036854775807'), small: new Int32(1), dbl: new Double(1), neg0: new Double(-0), dec: Decimal128.fromString('12345.678901234567890123') },
    { _id: 'plain', int: 7, float: 7.5, bool: true, nul: null, arr: [1, 'two', { three: 3 }, [4]], nested: { deep: { deeper: { deepest: 'x' } } }, re: /ab+c/i, ts: new Timestamp({ t: 1700000000, i: 3 }), min: new MinKey(), max: new MaxKey(), emoji: 'नमस्ते 😀 Zürich' },
    { _id: 7, intId: true },
    { _id: new Date('2026-05-05T05:05:05Z'), dateId: true }
  ]);
  await src.createCollection('empty_with_index');
  await src.collection('empty_with_index').createIndex({ k: 1 }, { name: 'k_1' });
  await src.createCollection('log', { capped: true, size: 100000, max: 50 });
  await src.collection('log').insertMany(Array.from({ length: 30 }, (_, i) => ({ i, line: `entry ${i}` })));
  if (huge) await src.collection('huge').insertOne({ _id: 'near-limit', blob: crypto.randomBytes(10 * 1024 * 1024) }); // a 10 MB document
  await src.createCollection('active_users', { viewOn: 'users', pipeline: [{ $match: { active: true } }] });
};

const count = (db, name) => db.collection(name).countDocuments();

test('a full copy is identical: every document, index and collection option, and the proof says so', async () => {
  await seed();
  await dst.dropDatabase();
  const lines = [];
  const summary = await copyDatabase(src, dst, { log: (l) => lines.push(l), batchDocs: 200 }); // small batches: many round trips
  assert.equal(summary.messages.docs, 3200);
  assert.equal(summary.media.docs, 3);
  assert.equal(summary.empty_with_index.docs, 0);
  const result = await verifyDatabases(src, dst);
  assert.deepEqual(result.problems, []);
  assert.equal(result.ok, true);
  assert.equal(result.collections.messages.docs, 3200);

  // spot checks of exact types and content on the copy
  const big = await dst.collection('numbers').findOne({ _id: 'long' }, { promoteLongs: false, promoteValues: false });
  assert.equal(big.big.toString(), '9223372036854775807');
  assert.equal(big.small._bsontype, 'Int32');
  assert.equal(big.dbl._bsontype, 'Double');
  assert.equal(big.dec.toString(), '12345.678901234567890123');
  const photo = await dst.collection('media').findOne({ token: 'photo-big' });
  const original = await src.collection('media').findOne({ token: 'photo-big' });
  assert.ok(Buffer.from(photo.data.buffer).equals(Buffer.from(original.data.buffer)), 'the photo bytes are identical');
  assert.deepEqual((await dst.collection('numbers').findOne({ _id: 'plain' })).emoji, 'नमस्ते 😀 Zürich');
  assert.ok(await dst.collection('numbers').findOne({ _id: 7 }));
  assert.ok(await dst.collection('numbers').findOne({ _id: new Date('2026-05-05T05:05:05Z') }));

  // the rules that protect the data are still there: unique, TTL, partial, text, compound, capped, view
  const names = (await dst.collection('users').indexes()).map((i) => i.name).sort();
  assert.deepEqual(names, ['_id_', 'active_partial', 'email_1', 'name_text_notes_text', 'phone_1', 'role_1_createdAt_-1', 'seenAt_ttl']);
  await assert.rejects(() => dst.collection('users').insertOne({ email: 'a@x.in' }), /duplicate key/i, 'the unique index works in the copy');
  const ttl = (await dst.collection('users').indexes()).find((i) => i.name === 'seenAt_ttl');
  assert.equal(ttl.expireAfterSeconds, 3600);
  assert.equal((await dst.collection('log').options()).capped, true);
  assert.equal(await count(dst, 'active_users'), 1, 'the view works');
  assert.ok(lines.some((l) => /messages/.test(l)));
});

test('the source is not touched: its stored bytes are the same after the copy as before', async () => {
  await seed();
  await dst.dropDatabase();
  const before = await verifyDatabases(src, src); // a database always equals itself; this just yields its checksums
  await copyDatabase(src, dst);
  const after = await verifyDatabases(src, src);
  assert.deepEqual(after.collections, before.collections);
  assert.equal(await count(src, 'messages'), 3200);
});

test('one changed byte, one missing document, one missing index or one extra collection in the copy is caught, and the document is named', async () => {
  await seed();
  await dst.dropDatabase();
  await copyDatabase(src, dst);

  // 1. a single character changed in one document
  const target = await dst.collection('users').findOne({ email: 'b@x.in' });
  await dst.collection('users').updateOne({ _id: target._id }, { $set: { name: 'Raj Shah.' } });
  let r = await verifyDatabases(src, dst);
  assert.equal(r.ok, false);
  assert.match(r.problems.join('\n'), /"users": the stored bytes are not identical/);
  assert.match(r.problems.join('\n'), new RegExp(target._id.toString()), 'the different document is named');
  await dst.collection('users').updateOne({ _id: target._id }, { $set: { name: 'Raj Shah' } });
  assert.equal((await verifyDatabases(src, dst)).ok, true, 'put back, it is identical again');

  // 2. a document missing from the copy
  const gone = await dst.collection('messages').findOne({ n: 1500 });
  await dst.collection('messages').deleteOne({ _id: gone._id });
  r = await verifyDatabases(src, dst);
  assert.equal(r.ok, false);
  assert.match(r.problems.join('\n'), /3200 documents in the source but 3199 in the copy/);
  assert.match(r.problems.join('\n'), new RegExp(gone._id.toString()));
  await dst.collection('messages').insertOne(await src.collection('messages').findOne({ _id: gone._id }));

  // 3. an index missing, and an extra collection
  await dst.collection('users').dropIndex('email_1');
  await dst.collection('stray').insertOne({ x: 1 });
  r = await verifyDatabases(src, dst);
  assert.equal(r.ok, false);
  assert.match(r.problems.join('\n'), /index "email_1" of "users" is missing/);
  assert.match(r.problems.join('\n'), /collection "stray" exists only in the copy/);

  // 4. a different type for the same value (an Int32 stored where a Double was) is a different byte string
  await dst.collection('stray').drop();
  await dst.collection('users').createIndex({ email: 1 }, { unique: true, name: 'email_1' });
  await dst.collection('numbers').replaceOne({ _id: 'long' }, { _id: 'long', big: Long.fromString('9223372036854775807'), small: new Int32(1), dbl: new Int32(1), neg0: new Double(-0), dec: Decimal128.fromString('12345.678901234567890123') });
  r = await verifyDatabases(src, dst);
  assert.equal(r.ok, false);
  assert.match(r.problems.join('\n'), /"numbers"/);
});

test('a target that already holds data is refused, untouched; --drop replaces only the target', async () => {
  await seed();
  await dst.dropDatabase();
  await copyDatabase(src, dst);
  await dst.collection('users').insertOne({ email: 'extra@x.in' });
  await assert.rejects(() => copyDatabase(src, dst), /already holds data/);
  assert.equal(await count(dst, 'users'), 3, 'nothing was changed by the refused copy');
  await copyDatabase(src, dst, { drop: true });
  assert.equal(await count(dst, 'users'), 2, 'the target was replaced by the source');
  assert.equal((await verifyDatabases(src, dst)).ok, true);
  assert.equal(await count(src, 'users'), 2, 'the source was never changed');
});

test('copying a database onto itself is refused before anything happens', () => {
  assert.throws(() => assertDifferentDatabases('mongodb+srv://u:p@cluster0.abc.mongodb.net/crm?x=1', 'mongodb+srv://u2:p2@cluster0.abc.mongodb.net/crm', 'crm', 'crm'), /same database/);
  assert.throws(() => assertDifferentDatabases('mongodb://127.0.0.1:27017/crm', 'mongodb://u:p@127.0.0.1:27017/crm', 'crm', 'crm'), /same database/);
  assert.doesNotThrow(() => assertDifferentDatabases('mongodb+srv://u:p@cluster0.abc.mongodb.net/crm', 'mongodb://u:p@127.0.0.1:27017/crm', 'crm', 'crm'));
  assert.doesNotThrow(() => assertDifferentDatabases('mongodb://127.0.0.1:27017/a', 'mongodb://127.0.0.1:27017/b', 'a', 'b'));
});

test('passwords never appear in what is printed', () => {
  assert.equal(hidePassword('mongodb+srv://crm_user:S3cr%40t@cluster0.abc.mongodb.net/crm'), 'mongodb+srv://***@cluster0.abc.mongodb.net/crm');
  assert.ok(!hidePassword('failed to connect to mongodb://root:hunter2@127.0.0.1:27017').includes('hunter2'));
});

test('an empty database copies to an empty database and verifies', async () => {
  await src.dropDatabase();
  await dst.dropDatabase();
  assert.deepEqual(await copyDatabase(src, dst), {});
  const r = await verifyDatabases(src, dst);
  assert.equal(r.ok, true);
  assert.deepEqual(r.collections, {});
});

test('BSON round trip sanity: the tool relies on exact type preservation', () => {
  const doc = { i: new Int32(1), d: new Double(1), l: Long.fromNumber(1) };
  const again = BSON.deserialize(BSON.serialize(doc), { promoteValues: false, promoteLongs: false });
  assert.equal(Buffer.from(BSON.serialize(again)).equals(Buffer.from(BSON.serialize(doc))), true);
});


// ---- the database user the server setup creates can only read and write (no admin powers); the tool must work with exactly that ----
test('it works with the restricted database user the server uses (readWrite only, password required) - copy, drop-and-recopy, verify', async () => {
  const locked = await MongoMemoryServer.create({ auth: { enable: true, customRootName: 'root', customRootPwd: 'rootpw-123' }, instance: { launchTimeout: 60000 } });
  try {
    const admin = await MongoClient.connect(locked.getUri().replace('mongodb://', 'mongodb://root:rootpw-123@') + '?authSource=admin');
    await admin.db('crm').command({ createUser: 'svc', pwd: 'svcpw-456', roles: [{ role: 'readWrite', db: 'crm' }] });
    await admin.close();
    const base = locked.getUri().replace('mongodb://', 'mongodb://svc:svcpw-456@');
    const restricted = await MongoClient.connect(`${base}crm?authSource=crm`);
    try {
      await seed();
      const target = restricted.db('crm');
      await copyDatabase(src, target);                 // first copy into an empty database
      assert.equal((await verifyDatabases(src, target)).ok, true);
      await copyDatabase(src, target, { drop: true }); // the second copy replaces the first (rehearsal, then the real move)
      const result = await verifyDatabases(src, target);
      assert.deepEqual(result.problems, []);
      assert.equal(await target.collection('messages').countDocuments(), 3200);
      assert.equal(await target.collection('active_users').countDocuments(), 1, 'the view works');
      // and the least-privilege user really is restricted: it cannot do what an administrator can
      await assert.rejects(() => restricted.db('crm').command({ dropDatabase: 1 }), /not authorized|unauthorized/i);
      // ...in particular it lacks the "skip the document checks" privilege: this is exactly what failed on the real server before
      await assert.rejects(() => target.collection('probe').insertOne({ a: 1 }, { bypassDocumentValidation: true }), /not authorized|unauthorized/i);
    } finally {
      await restricted.close();
    }
  } finally {
    await locked.stop();
  }
});

// ---- the command-line tool exactly as it is run on the server ----
import { runProcess } from './runProcess.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const script = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../scripts/migrate-mongo.mjs');
const run = (env, ...args) => runProcess(process.execPath, [script, ...args], { env: { ...process.env, MIGRATE_CONNECT_TIMEOUT_MS: '10000', MIGRATE_SOCKET_TIMEOUT_MS: '60000', ...env }, timeoutMs: 180000 });

test('the migrate-mongo command: copies and verifies (exit 0), prints no password, and refuses unsafe runs (exit 1/2)', async () => {
  await seed({ messages: 200, huge: false }); // lighter data: this test runs the whole tool seven times
  await dst.dropDatabase();
  const withPassword = (uri, db) => uri.replace('mongodb://', 'mongodb://svc:S3cretPassw0rd@').replace(/\/(\?.*)?$/, `/${db}$1`);
  // the in-memory servers have no users, so the "password" is simply carried in the text and then must never be printed
  const SOURCE = a.getUri('old');
  const TARGET = b.getUri('new');

  const missing = (await run({ SOURCE_MONGODB_URI: '', TARGET_MONGODB_URI: '' }));
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /SOURCE_MONGODB_URI/);

  const same = (await run({ SOURCE_MONGODB_URI: SOURCE, TARGET_MONGODB_URI: SOURCE }));
  assert.equal(same.status, 1);
  assert.match(same.stderr, /same database/);

  const bad = (await run({ SOURCE_MONGODB_URI: SOURCE, TARGET_MONGODB_URI: TARGET }, '--nonsense'));
  assert.equal(bad.status, 2);

  const ok = (await run({ SOURCE_MONGODB_URI: SOURCE, TARGET_MONGODB_URI: TARGET }));
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  assert.match(ok.stdout, /IDENTICAL: all \d+ documents in \d+ collections/);
  assert.match(ok.stdout, /messages\s+200 documents/);
  assert.equal(await count(dst, 'messages'), 200);

  const again = (await run({ SOURCE_MONGODB_URI: SOURCE, TARGET_MONGODB_URI: TARGET }));
  assert.equal(again.status, 1, 'a second plain run is refused: the target is not empty');
  assert.match(again.stderr, /already holds data/);

  const inspected = (await run({ SOURCE_MONGODB_URI: SOURCE, TARGET_MONGODB_URI: '' }, '--inspect'));
  assert.equal(inspected.status, 0, inspected.stdout + inspected.stderr);
  assert.match(inspected.stdout, /messages\s+200 documents/);
  assert.match(inspected.stdout, /TOTAL \d+ collections/);

  const verifyOnly = (await run({ SOURCE_MONGODB_URI: SOURCE, TARGET_MONGODB_URI: TARGET }, '--verify-only'));
  assert.equal(verifyOnly.status, 0, verifyOnly.stdout + verifyOnly.stderr);

  await dst.collection('users').updateOne({ email: 'a@x.in' }, { $set: { notes: 'changed after the copy' } });
  const drifted = (await run({ SOURCE_MONGODB_URI: SOURCE, TARGET_MONGODB_URI: TARGET }, '--verify-only'));
  assert.equal(drifted.status, 1, 'a changed byte makes the verification fail');
  assert.match(drifted.stdout, /NOT IDENTICAL/);

  // a practice run while the source is in use: changed documents are reported but not fatal; a missing index still is
  const live = (await run({ SOURCE_MONGODB_URI: SOURCE, TARGET_MONGODB_URI: TARGET }, '--verify-only', '--live'));
  assert.equal(live.status, 0, live.stdout + live.stderr);
  assert.match(live.stdout, /SMALL DIFFERENCES/);
  await dst.collection('users').dropIndex('email_1');
  const structural = (await run({ SOURCE_MONGODB_URI: SOURCE, TARGET_MONGODB_URI: TARGET }, '--verify-only', '--live'));
  assert.equal(structural.status, 1, 'a missing index is never excused as live drift');
  assert.match(structural.stdout, /NOT IDENTICAL/);

  const redone = (await run({ SOURCE_MONGODB_URI: SOURCE, TARGET_MONGODB_URI: TARGET }, '--drop'));
  assert.equal(redone.status, 0, redone.stdout + redone.stderr);

  // an unreachable target fails cleanly and shows no password
  const unreachable = (await run({ SOURCE_MONGODB_URI: SOURCE, TARGET_MONGODB_URI: withPassword('mongodb://127.0.0.1:1/', 'new'), MIGRATE_CONNECT_TIMEOUT_MS: '2500' }));
  assert.equal(unreachable.status, 1);
  assert.ok(!(unreachable.stdout + unreachable.stderr).includes('S3cretPassw0rd'), 'the password is never printed');
});
