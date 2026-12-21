import { startDbApp } from './helpers-db.js';
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';

// Departments are an HR setting: reading and changing them both need hr_settings.canUpdate, same as the rights screen.

let app;
let admin;
let sales;
let manager;

const api = (path = '', opts = {}) => app.call(`/api/hr/departments${path}`, opts);

before(async () => {
  app = await startDbApp();
  [admin, sales, manager] = await Promise.all(['Admin', 'Sales', 'Ops'].map((r) => app.makeUser(r)));
});
after(async () => {
  await app.close();
});

test('nobody signed out can list, create, change or remove a department', async () => {
  assert.equal((await api('')).status, 401);
  assert.equal((await api('', { method: 'POST', json: { name: 'Sales' } })).status, 401);
  assert.equal((await api('/x', { method: 'PATCH', json: { name: 'x' } })).status, 401);
  assert.equal((await api('/x', { method: 'DELETE' })).status, 401);
});

test('a plain Sales/Ops account cannot even read the list (hr_settings defaults to read-only, but this route needs canUpdate)', async () => {
  const r = (await api('', { token: sales.token })).body;
  assert.equal(r.success, false);
  assert.match(r.message, /Permission Denied|Access Denied/);
});

test('an Admin creates a department with a manager, and it is listed with the manager populated', async () => {
  const created = (await api('', { method: 'POST', token: admin.token, json: { name: 'Operations', code: 'ops', managerId: String(manager.user._id) } })).body;
  assert.equal(created.success, true, created.message);
  assert.equal(created.data.name, 'Operations');
  assert.equal(created.data.code, 'OPS');

  const list = (await api('', { token: admin.token })).body;
  assert.equal(list.success, true);
  assert.equal(list.data.length, 1);
  assert.equal(list.data[0].managerId.email, manager.user.email);
});

test('a department name is required, in plain words', async () => {
  const r = (await api('', { method: 'POST', token: admin.token, json: { name: '   ' } })).body;
  assert.equal(r.success, false);
  assert.match(r.message, /name is required/);
});

test('updating a department changes only what was sent, and it can be deactivated', async () => {
  const created = (await api('', { method: 'POST', token: admin.token, json: { name: 'Finance' } })).body.data;
  const updated = (await api(`/${created._id}`, { method: 'PATCH', token: admin.token, json: { active: false } })).body;
  assert.equal(updated.success, true, updated.message);
  assert.equal(updated.data.name, 'Finance');
  assert.equal(updated.data.active, false);
});

test('updating or deleting a department that does not exist is refused, not a server error', async () => {
  const fakeId = '507f1f77bcf86cd799439099';
  const upd = (await api(`/${fakeId}`, { method: 'PATCH', token: admin.token, json: { name: 'x' } })).body;
  assert.equal(upd.success, false);
  assert.match(upd.message, /not found/);
  const del = (await api(`/${fakeId}`, { method: 'DELETE', token: admin.token })).body;
  assert.equal(del.success, false);
  assert.match(del.message, /not found/);
});

test('an Admin removes a department', async () => {
  const created = (await api('', { method: 'POST', token: admin.token, json: { name: 'Temp' } })).body.data;
  const removed = (await api(`/${created._id}`, { method: 'DELETE', token: admin.token })).body;
  assert.equal(removed.success, true, removed.message);
  const list = (await api('', { token: admin.token })).body.data;
  assert.ok(!list.some((d) => d._id === created._id));
});

test('hostile requests never cause a server error', async () => {
  for (const json of [null, [], 'text', 5, { name: { $gt: '' } }, { name: 'x', managerId: { $ne: null } }]) {
    const r = await api('', { method: 'POST', token: admin.token, json });
    assert.ok(r.status < 500, `${JSON.stringify(json)} -> ${r.status}`);
  }
});
