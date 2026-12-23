import { startDbApp } from './helpers-db.js';
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

// Every sign-in and sign-out keeps where it happened: the coordinates the browser gave, and a readable place name looked up
// afterwards. An Admin reads them on the Attendance page; nobody else can.

let app;
let admin;
let employee;
let geo; // a stand-in for the place-name service, so no test touches the internet
let asked = 0;

before(async () => {
  geo = http.createServer((req, res) => {
    asked += 1;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ display_name: 'Somewhere, India', address: { suburb: 'Alkapuri', city: 'Vadodara', state: 'Gujarat' } }));
  });
  await new Promise((r) => geo.listen(0, '127.0.0.1', r));
  app = await startDbApp();
  process.env.REVERSE_GEOCODE = 'on';
  process.env.REVERSE_GEOCODE_URL = `http://127.0.0.1:${geo.address().port}/reverse`;
  admin = await app.makeUser('Admin');
  employee = await app.makeUser('Sales', { hrStatus: 'verified' });
});
after(async () => {
  process.env.REVERSE_GEOCODE = 'off';
  await app.close();
  await new Promise((r) => geo.close(r));
});

const activity = (opts = {}, query = '') => app.call(`/api/hr/attendance/login-activity${query}`, opts);
const until = async (fn, ms = 4000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 50)); } return null; };

test('a sign-in and a sign-out keep their coordinates and, a moment later, the place name', async () => {
  const login = (await app.call('/api/auth/login', { method: 'POST', json: { email: employee.user.email, password: 'password-123', lat: 22.3072, lng: 73.1812, accuracy: 20 } })).body;
  assert.equal(login.success, true, login.message);
  const out = (await app.call('/api/auth/logout', { method: 'POST', token: employee.token, json: { lat: 22.3101, lng: 73.1905, accuracy: 35 } })).body;
  assert.equal(out.success, true, out.message);

  const rows = await until(async () => {
    const body = (await activity({ token: admin.token })).body;
    return body.success && body.data.length === 2 && body.data.every((e) => e.place) ? body.data : null;
  });
  assert.ok(rows, 'both events show a place name');
  const byType = Object.fromEntries(rows.map((e) => [e.type, e]));
  assert.equal(byType.login.place, 'Alkapuri, Vadodara, Gujarat');
  assert.equal(byType.login.lat, 22.3072);
  assert.equal(byType.logout.lng, 73.1905);
  assert.equal(byType.login.user.email, employee.user.email, 'says who it was');
  assert.equal(asked, 2, 'two different spots were looked up');
});

test('the same spot is looked up once, and a sign-in with no location simply has no place', async () => {
  const before = asked;
  await app.call('/api/auth/login', { method: 'POST', json: { email: employee.user.email, password: 'password-123', lat: 22.3073, lng: 73.1813 } });
  await app.call('/api/auth/login', { method: 'POST', json: { email: employee.user.email, password: 'password-123' } });
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(asked, before, 'about the same spot as before (within ~100 m): answered from memory');
  const rows = (await activity({ token: admin.token })).body.data;
  const noLoc = rows.find((e) => e.lat == null);
  assert.ok(noLoc);
  assert.equal(noLoc.place, '');
});

test('only an Admin can read the sign-in locations, and a bad filter is not an error', async () => {
  assert.equal((await activity()).status, 401);
  const denied = (await activity({ token: employee.token })).body;
  assert.equal(denied.success, false);
  assert.match(denied.message, /Permission Denied|Access Denied/);
  const one = (await activity({ token: admin.token }, `?userId=${employee.user._id}&from=2020-01-01&to=2099-01-01`)).body;
  assert.equal(one.success, true);
  assert.ok(one.data.length >= 3);
  const odd = (await activity({ token: admin.token }, '?userId=%7B%22%24gt%22%3A%22%22%7D&from=nope')).body;
  assert.equal(odd.success, true);
});

test('a place-name service that is down just leaves the name blank', async () => {
  const { reverseGeocode, clearGeocodeCache } = await import('../../src/utils/reverseGeocode.js');
  clearGeocodeCache();
  const was = process.env.REVERSE_GEOCODE_URL;
  process.env.REVERSE_GEOCODE_URL = 'http://127.0.0.1:1/reverse';
  assert.equal(await reverseGeocode(10, 10), '');
  assert.equal(await reverseGeocode('x', 10), '');
  assert.equal(await reverseGeocode(100, 10), '');
  process.env.REVERSE_GEOCODE_URL = was;
});

test('an Admin can delete picked sign-in records, or everything in a date range; nobody else can', async () => {
  const mk = async () => (await app.call('/api/auth/login', { method: 'POST', json: { email: employee.user.email, password: 'password-123', lat: 12.9, lng: 77.5 } })).body.success;
  for (let i = 0; i < 3; i++) assert.equal(await mk(), true);
  const list = async () => (await activity({ token: admin.token })).body.data;
  const all = await list();
  assert.ok(all.length >= 3);
  const del = (json, token = admin.token) => app.call('/api/hr/attendance/login-activity', { method: 'DELETE', token, json });

  assert.equal((await del({ ids: [String(all[0]._id)] }, employee.token)).body.success, false, 'an employee cannot');
  assert.equal((await app.call('/api/hr/attendance/login-activity', { method: 'DELETE', json: {} })).status, 401);
  assert.equal((await list()).length, all.length, 'nothing was deleted by the refused calls');

  const picked = (await del({ ids: [String(all[0]._id), String(all[1]._id), 'not-an-id', String(all[0]._id)] })).body;
  assert.equal(picked.success, true, picked.message);
  assert.equal(picked.data.deleted, 2, 'only the two real, distinct records');
  assert.equal((await list()).length, all.length - 2);

  assert.equal((await del({})).body.success, false, 'asking for nothing in particular is refused in words');
  assert.equal((await del({ ids: [] })).body.success, false);
  assert.equal((await del({ ids: ['x'] })).body.success, false);
  assert.equal((await del(null)).body.success, false);

  const range = (await del({ all: true, from: '2000-01-01', to: '2000-12-31' })).body;
  assert.equal(range.data.deleted, 0, 'a range with nothing in it deletes nothing');
  const everything = (await del({ all: true, from: '2020-01-01', to: '2099-01-01' })).body;
  assert.equal(everything.success, true);
  assert.equal(everything.data.deleted, all.length - 2);
  assert.equal((await list()).length, 0);
});
