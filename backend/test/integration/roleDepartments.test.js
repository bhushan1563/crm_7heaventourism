import { startDbApp } from './helpers-db.js';
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';

// Someone who comes from the CRM already has a role (Ops, Sales...), which is their team: they are put in the department of that name
// automatically, so an Admin never sees "Ops / Unassigned".

let app;
let admin;
let U;
let D;
let seedDatabase;

before(async () => {
  app = await startDbApp();
  admin = await app.makeUser('Admin');
  U = (await import('../../src/models/User.js')).default;
  D = (await import('../../src/models/Department.js')).default;
  ({ seedDatabase } = await import('../../src/utils/seedData.js'));
});
after(async () => { await app.close(); });

const deptName = async (id) => (id ? (await D.findById(id).lean())?.name : null);
const createUser = (role, n) => app.call('/api/users', { method: 'POST', token: admin.token, json: { email: `new${n}@test.local`, password: 'Str0ng!Passw0rd#1', firstName: 'New', lastName: role, role } });

test('the first start fills in everybody who had no department, and creates the role departments', async () => {
  const ops = await app.makeUser('Ops'); // Mayuri: an Ops account with no department
  const sales = await app.makeUser('Sales');
  const custom = await D.create({ name: 'Accounts' });
  const placed = await app.makeUser('Sales');
  await U.updateOne({ _id: placed.user._id }, { $set: { department: custom._id } }); // put there on purpose
  await seedDatabase();
  const after1 = async (u) => deptName((await U.findById(u.user._id).lean()).department);
  assert.equal(await after1(ops), 'Ops');
  assert.equal(await after1(sales), 'Sales');
  assert.equal(await after1(placed), 'Accounts', 'a deliberate choice is never overwritten');
  const names = (await D.find().lean()).map((d) => d.name).sort();
  assert.deepEqual(names, ['Accounts', 'Admin', 'Ops', 'Sales', 'Viewer']);
});

test('it runs once: a department an Admin deletes does not come back at the next start', async () => {
  await D.deleteOne({ name: 'Viewer' });
  await seedDatabase();
  assert.equal(await D.countDocuments({ name: 'Viewer' }), 0);
});

test('an existing department with the same name is reused (any capitals), not duplicated', async () => {
  await D.updateOne({ name: 'Ops' }, { $set: { name: 'ops' } });
  const r = (await createUser('Ops', 1)).body;
  assert.equal(r.success, true, r.message);
  assert.equal(await D.countDocuments({ name: /^ops$/i }), 1);
  assert.equal(await deptName(r.data.department), 'ops');
});

test('a user created in the CRM starts in the department of their role, creating it when missing', async () => {
  const r = (await createUser('Viewer', 2)).body;
  assert.equal(r.success, true, r.message);
  assert.equal(await deptName(r.data.department), 'Viewer');
  assert.equal(await D.countDocuments({ name: 'Viewer' }), 1);
});

test('changing a role moves the person to the new role\'s department, unless they were put elsewhere on purpose', async () => {
  const a = (await createUser('Sales', 3)).body.data;
  const b = (await createUser('Sales', 4)).body.data;
  const accounts = await D.findOne({ name: 'Accounts' });
  await U.updateOne({ _id: b._id }, { $set: { department: accounts._id } });
  for (const id of [a._id, b._id]) {
    const r = (await app.call(`/api/users/${id}`, { method: 'PUT', token: admin.token, json: { role: 'Ops' } })).body;
    assert.equal(r.success, true, r.message);
  }
  assert.equal(await deptName((await U.findById(a._id).lean()).department), 'ops', 'followed the role');
  assert.equal(await deptName((await U.findById(b._id).lean()).department), 'Accounts', 'a deliberate department stays');
});
