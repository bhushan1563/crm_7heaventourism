import { startDbApp } from './helpers-db.js';
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';

let app;
let admin;
let employee;

const api = (path = '', opts = {}) => app.call(`/api/hr/announcements${path}`, opts);

before(async () => {
  app = await startDbApp();
  admin = await app.makeUser('Admin');
  employee = await app.makeUser('Sales');
});
after(async () => {
  await app.close();
});

test('nobody signed out can read, post, change or remove an announcement', async () => {
  assert.equal((await api('')).status, 401);
  assert.equal((await api('', { method: 'POST', json: { title: 'x', body: 'y' } })).status, 401);
  assert.equal((await api('/x', { method: 'PATCH', json: {} })).status, 401);
  assert.equal((await api('/x', { method: 'DELETE' })).status, 401);
});

test('a plain employee can read announcements but not post one', async () => {
  const empty = (await api('', { token: employee.token })).body;
  assert.equal(empty.success, true, empty.message);
  assert.deepEqual(empty.data, []);

  const denied = (await api('', { method: 'POST', token: employee.token, json: { title: 'x', body: 'y' } })).body;
  assert.equal(denied.success, false);
  assert.match(denied.message, /Permission Denied|Access Denied/);
});

test('an Admin posts an announcement, and the employee can read it', async () => {
  const created = (await api('', { method: 'POST', token: admin.token, json: { title: 'Office closed', body: 'Closed for Diwali on the 20th.', pinned: true } })).body;
  assert.equal(created.success, true, created.message);
  assert.equal(created.data.createdByName, `${admin.user.firstName} ${admin.user.lastName}`.trim());

  const list = (await api('', { token: employee.token })).body.data;
  assert.equal(list.length, 1);
  assert.equal(list[0].title, 'Office closed');
  assert.equal(list[0].pinned, true);
});

test('a missing title or body is refused in plain words', async () => {
  const noTitle = (await api('', { method: 'POST', token: admin.token, json: { title: '  ', body: 'y' } })).body;
  assert.equal(noTitle.success, false);
  assert.match(noTitle.message, /title/);
  const noBody = (await api('', { method: 'POST', token: admin.token, json: { title: 'x', body: '  ' } })).body;
  assert.equal(noBody.success, false);
  assert.match(noBody.message, /write the announcement/);
});

test('pinned announcements sort first, newest first within each group', async () => {
  await api('', { method: 'POST', token: admin.token, json: { title: 'Second', body: 'b', pinned: false } });
  const list = (await api('', { token: employee.token })).body.data;
  assert.deepEqual(list.map((a) => a.title), ['Office closed', 'Second']);
});

test('an Admin edits and then removes an announcement; a missing one is refused, not a server error', async () => {
  const second = (await api('', { token: admin.token })).body.data.find((a) => a.title === 'Second');
  const edited = (await api(`/${second._id}`, { method: 'PATCH', token: admin.token, json: { pinned: true } })).body;
  assert.equal(edited.success, true, edited.message);
  assert.equal(edited.data.pinned, true);

  const removed = (await api(`/${second._id}`, { method: 'DELETE', token: admin.token })).body;
  assert.equal(removed.success, true, removed.message);

  const missing = (await api('/507f1f77bcf86cd799439099', { method: 'PATCH', token: admin.token, json: { pinned: true } })).body;
  assert.equal(missing.success, false);
  assert.match(missing.message, /not found/);
});

test('an employee cannot edit or remove an announcement', async () => {
  const list = (await api('', { token: employee.token })).body.data;
  const r = (await api(`/${list[0]._id}`, { method: 'PATCH', token: employee.token, json: { pinned: false } })).body;
  assert.equal(r.success, false);
  assert.match(r.message, /Permission Denied|Access Denied/);
});

test('hostile requests never cause a server error', async () => {
  for (const json of [null, [], 'text', 5, { title: { $gt: '' }, body: 'y' }]) {
    const r = await api('', { method: 'POST', token: admin.token, json });
    assert.ok(r.status < 500, `${JSON.stringify(json)} -> ${r.status}`);
  }
});
