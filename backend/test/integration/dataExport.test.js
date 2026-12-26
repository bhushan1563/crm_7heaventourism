import { startDbApp, fakeImage } from './helpers-db.js';
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';

// "Download all app data": an Admin gets every table of the app as plain rows; nobody else gets anything; the things that are
// secrets (photo bytes, SMTP password, push keys, chat ciphertext) never leave; and the other Admins are told it happened.

let app;
let admin;
let admin2;
let sales;
let hrManager;

const get = (token) => app.call('/api/data-export', { token });
const table = (body, name) => body.collections.find((c) => c.name === name);

before(async () => {
  app = await startDbApp();
  [admin, admin2, sales] = await Promise.all(['Admin', 'Admin', 'Sales'].map((r) => app.makeUser(r)));
  hrManager = await app.makeUser('Sales');
  const { default: RightModel } = await import('../../src/models/Right.js');
  await RightModel.create({ userId: String(hrManager.user._id), module: 'hr_settings', canRead: true, canCreate: false, canUpdate: true, canDelete: false });

  const db = mongoose.connection.db;
  await db.collection('guests').insertOne({
    name: 'Mr Rao', phone: '+91 98765 43210', notes: '=HYPERLINK("http://evil")', tags: ['vip', 'family'],
    trip: { destination: 'Bali', days: 5, extras: [{ a: 1 }, { b: 2 }] }, when: new Date('2026-01-02T03:04:05Z'), big: 'x'.repeat(40000)
  });
  const { default: HrSettingsModel } = await import('../../src/models/HrSettings.js');
  await HrSettingsModel.create({ key: 'hr-settings' });
  await db.collection('hrsettings').updateMany({}, { $set: { 'smtp.pass': 'super-secret' } });
  const { default: UserModel } = await import('../../src/models/User.js');
  await UserModel.updateOne({ _id: sales.user._id }, { $set: { avatar: `data:image/png;base64,${'A'.repeat(5000)}`, pushSubscriptions: [{ endpoint: 'https://push.example/secret', keys: { p256dh: 'k1', auth: 'k2' } }] } });
  const { default: MediaModel } = await import('../../src/models/Media.js');
  await MediaModel.create({ token: 't1', mime: 'image/png', width: 10, height: 10, size: 99, sha256: 'a'.repeat(64), purpose: 'hotel', data: fakeImage.png(10, 10, 5000), createdBy: 'x' });
  const { encryptText } = await import('../../src/utils/chatCrypto.js');
  const { default: ChatMessageModel } = await import('../../src/models/ChatMessage.js');
  const { default: ChatThreadModel } = await import('../../src/models/ChatThread.js');
  const thread = await ChatThreadModel.create({ type: 'direct', participants: [admin.user._id, sales.user._id], createdBy: admin.user._id });
  await ChatMessageModel.create({ thread: thread._id, sender: sales.user._id, senderName: 'Sales', ...encryptText('see you at the airport') });
});
after(async () => { await app.close(); });

test('nobody signed out, and no ordinary account, can download it', async () => {
  assert.equal((await app.call('/api/data-export')).status, 401);
  const r = (await get(sales.token));
  assert.equal(r.body.success, false);
  assert.ok(!r.body.collections);
});

test('even someone given the HR-settings right is refused unless they are an Admin', async () => {
  const r = (await get(hrManager.token)).body;
  assert.equal(r.success, false);
  assert.match(r.message, /Only an Admin/);
  assert.ok(!r.collections);
});

test('an Admin gets every table, with the people\'s login ids and their scrambled (not real) passwords', async () => {
  const r = (await get(admin.token)).body;
  assert.equal(r.success, true, r.message);
  const names = r.collections.map((c) => c.name);
  for (const n of ['users', 'guests', 'hrsettings', 'media', 'chatmessages', 'notifications']) assert.ok(names.includes(n) || n === 'notifications', `${n} missing from ${names}`);
  const users = table(r, 'users');
  assert.equal(users.count, 4);
  assert.ok(users.columns.includes('email') && users.columns.includes('password') && users.columns.includes('_id'));
  const row = users.rows.find((x) => x.email === sales.user.email);
  assert.equal(row._id, String(sales.user._id));
  assert.match(row.password, /^\$2[aby]\$/, 'a bcrypt hash - the typed password cannot be recovered');
  assert.notEqual(row.password, 'password-123');
  assert.equal(r.collections.every((c) => !c.name.startsWith('system.')), true);
});

test('values become plain cells: nested fields get dotted columns, lists and dates are readable, one cell never exceeds Excel\'s limit', async () => {
  const guests = table((await get(admin.token)).body, 'guests');
  const g = guests.rows[0];
  assert.equal(g['trip.destination'], 'Bali');
  assert.equal(g['trip.days'], 5);
  assert.equal(g.tags, 'vip, family');
  assert.equal(g['trip.extras'], '[{"a":1},{"b":2}]');
  assert.equal(g.when, '2026-01-02T03:04:05.000Z');
  assert.ok(g.big.length <= 32000);
  assert.match(g.big, /cut: too long/);
  assert.equal(g.notes, '=HYPERLINK("http://evil")', 'the data itself is untouched; the file writer protects the spreadsheet');
  assert.equal(typeof g._id, 'string');
});

test('secrets stay on the server: photo bytes, SMTP password, push keys, embedded pictures', async () => {
  const body = (await get(admin.token)).body;
  const media = table(body, 'media');
  assert.equal(media.rows.length, 1);
  assert.ok(!media.columns.includes('data') && !media.columns.includes('thumb'));
  assert.equal(media.rows[0].token, 't1');
  assert.equal(media.rows[0].size, 99);
  const hr = table(body, 'hrsettings').rows[0];
  assert.ok(!Object.keys(hr).includes('smtp.pass'));
  const users = table(body, 'users');
  assert.ok(!users.columns.some((c) => c.startsWith('pushSubscriptions')));
  assert.equal(users.rows.find((x) => x.email === sales.user.email).avatar, '[embedded picture - not exported]');
  const text = JSON.stringify(body);
  for (const secret of ['super-secret', 'push.example/secret', 'k1', 'AAAAAAAAAAAAAAAAAAAA']) assert.ok(!text.includes(secret), `${secret} leaked`);
});

test('chat messages come out readable, without the encrypted parts', async () => {
  const chat = table((await get(admin.token)).body, 'chatmessages');
  assert.equal(chat.rows[0].text, 'see you at the airport');
  for (const c of ['ciphertext', 'iv', 'authTag']) assert.ok(!chat.columns.includes(c), c);
});

test('the other Admins are told about the download; the person who did it is not', async () => {
  await get(admin.token);
  await new Promise((r) => setTimeout(r, 300));
  const { default: NotificationModel } = await import('../../src/models/Notification.js');
  const told = await NotificationModel.find({ type: 'data_exported' }).lean();
  assert.ok(told.length >= 1);
  assert.ok(told.every((n) => String(n.user) === String(admin2.user._id)), 'only the other Admin');
  assert.match(told[0].body, /downloaded a copy of all the app's data/);
});
