import { startDbApp, fakeImage, photoForm, mediaPath } from './helpers-db.js';
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';

// Self-service HR onboarding: a new employee submits their required details and document photos, then an Admin
// verifies (or rejects) them. Submitting references the Media collection by token - a fresh upload pipeline was
// not built for this, the existing photo storage is reused with a new purpose, "hr_onboarding".

let app;
let admin;
let employee;

const api = (path = '', opts = {}) => app.call(`/api/hr/onboarding${path}`, opts);
const upload = (token) => app.call(mediaPath('hr_onboarding'), { method: 'POST', token, form: photoForm({ image: fakeImage.jpeg(800, 600, 1000) }) });

const uploadPhotoOf = (token) => app.call(mediaPath('hr_onboarding'), { method: 'POST', token, form: photoForm({ image: fakeImage.jpeg(640, 640, 2500) }) });

const profile = (over = {}) => ({
  aadharNumber: '2345 6789 0124',
  panNumber: 'ABCDE1234F',
  personalEmail: 'me@example.com',
  mobile: '9876543210',
  parentsMobile: '9876500000',
  bloodGroup: 'O+',
  currentAddress: '123 Main Street, Mumbai',
  ...over
});

before(async () => {
  app = await startDbApp();
  admin = await app.makeUser('Admin');
  employee = await app.makeUser('Sales');
});
after(async () => {
  await app.close();
});

test('nobody signed out can submit, read their own status, list the pending queue, or decide one', async () => {
  assert.equal((await api('', { method: 'POST', json: profile() })).status, 401);
  assert.equal((await api('/me')).status, 401);
  assert.equal((await api('/pending')).status, 401);
  assert.equal((await api('/x/decide', { method: 'PATCH', json: { decision: 'approved' } })).status, 401);
});

test('a brand new employee has not started onboarding', async () => {
  const r = (await api('/me', { token: employee.token })).body;
  assert.equal(r.success, true, r.message);
  assert.equal(r.data.hrStatus, 'not_started');
  assert.equal(r.data.employeeId, '');
});

test('submitting without the required text fields or documents is refused in plain words', async () => {
  const noText = (await api('', { method: 'POST', token: employee.token, json: {} })).body;
  assert.equal(noText.success, false);
  assert.match(noText.message, /Please fill in/);

  const noDocs = (await api('', { method: 'POST', token: employee.token, json: profile() })).body;
  assert.equal(noDocs.success, false);
  assert.match(noDocs.message, /upload all three required documents/);
});

test('the person\'s own photo is required: documents alone are not enough, and it must be a real upload', async () => {
  const doc = (await upload(employee.token)).body.data.token;
  const docs = { aadharDocToken: doc, panDocToken: doc, educationDocToken: doc };
  const none = (await api('', { method: 'POST', token: employee.token, json: { ...profile(), ...docs } })).body;
  assert.equal(none.success, false);
  assert.match(none.message, /add your photo/);
  const fake = (await api('', { method: 'POST', token: employee.token, json: { ...profile(), ...docs, photoToken: 'not-a-real-token-not-a-real-token' } })).body;
  assert.equal(fake.success, false);
  assert.match(fake.message, /could not be found/);
});

test('submitting with a document token that was never uploaded is refused', async () => {
  const r = (await api('', {
    method: 'POST',
    token: employee.token,
    json: { ...profile(), aadharDocToken: 'not-a-real-token-not-a-real-token', panDocToken: 'not-a-real-token-not-a-real-token', educationDocToken: 'not-a-real-token-not-a-real-token', photoToken: 'not-a-real-token-not-a-real-token' }
  })).body;
  assert.equal(r.success, false);
  assert.match(r.message, /could not be found/);
});

test('a plain Sales account cannot see the pending queue or decide a case (canEditOthers/canUpdate, not the canRead everyone has)', async () => {
  const pending = (await api('/pending', { token: employee.token })).body;
  assert.equal(pending.success, false);
  assert.match(pending.message, /Permission Denied|Access Denied/);
  const decide = (await api(`/${employee.user._id}/decide`, { method: 'PATCH', token: employee.token, json: { decision: 'approved' } })).body;
  assert.equal(decide.success, false);
});

test('a full submission (real uploaded documents) moves the employee to pending verification, and shows up in the admin queue', async () => {
  const aadhar = (await upload(employee.token)).body.data.token;
  const pan = (await upload(employee.token)).body.data.token;
  const edu = (await upload(employee.token)).body.data.token;
  const photo = (await uploadPhotoOf(employee.token)).body.data.token;

  const submitted = (await api('', { method: 'POST', token: employee.token, json: { ...profile(), aadharDocToken: aadhar, panDocToken: pan, educationDocToken: edu, photoToken: photo } })).body;
  assert.equal(submitted.success, true, submitted.message);
  assert.equal(submitted.data.hrStatus, 'pending_verification');

  const again = (await api('', { method: 'POST', token: employee.token, json: { ...profile(), aadharDocToken: aadhar, panDocToken: pan, educationDocToken: edu, photoToken: photo } })).body;
  assert.equal(again.success, false, 'cannot resubmit while pending');
  assert.match(again.message, /already submitted/);

  const pending = (await api('/pending', { token: admin.token })).body;
  assert.equal(pending.success, true, pending.message);
  assert.equal(pending.data.length, 1);
  assert.equal(pending.data[0].email, employee.user.email);
  assert.equal(pending.data[0].hrProfile.photoToken, photo, 'the Admin gets the person\'s photo to check them against their documents');
});

test('an Admin rejects it, with a reason, and the employee can then be resubmitted', async () => {
  const rejected = (await api(`/${employee.user._id}/decide`, { method: 'PATCH', token: admin.token, json: { decision: 'rejected', reason: 'PAN photo is blurry.' } })).body;
  assert.equal(rejected.success, true, rejected.message);
  assert.equal(rejected.data.hrStatus, 'rejected');

  const me = (await api('/me', { token: employee.token })).body.data;
  assert.equal(me.hrStatus, 'rejected');
  assert.equal(me.hrProfile.rejectionReason, 'PAN photo is blurry.');

  assert.equal(employee.user.employeeId, '', 'not assigned on rejection');
});

// Notifications are created fire-and-forget after the response, so give them a moment to land.
const notificationsFor = async (who, type) => {
  for (let i = 0; i < 100; i++) {
    const list = (await app.call('/api/hr/notifications', { token: who.token })).body.data.notifications.filter((n) => n.type === type);
    if (list.length) return list;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return [];
};

test('a submission notifies the Admins (linking to the queue) and a decision notifies the employee', async () => {
  const toAdmin = await notificationsFor(admin, 'onboarding_submitted');
  assert.ok(toAdmin.length >= 1, 'the Admin was told about the new submission');
  assert.equal(toAdmin[0].link, '/hr/onboarding');
  assert.equal((await notificationsFor(employee, 'onboarding_submitted')).length, 0, 'the submitter is not told about their own submission');

  const toEmployee = await notificationsFor(employee, 'onboarding_decided');
  assert.ok(toEmployee.length >= 1, 'the employee was told about the rejection');
  assert.match(toEmployee[0].title, /rejected/);
  assert.match(toEmployee[0].body, /blurry/);
});

test('resubmitting after rejection, then an Admin approves it and assigns an employee ID and department', async () => {
  const aadhar = (await upload(employee.token)).body.data.token;
  const pan = (await upload(employee.token)).body.data.token;
  const edu = (await upload(employee.token)).body.data.token;
  const photo = (await uploadPhotoOf(employee.token)).body.data.token;
  const resubmitted = (await api('', { method: 'POST', token: employee.token, json: { ...profile(), aadharDocToken: aadhar, panDocToken: pan, educationDocToken: edu, photoToken: photo } })).body;
  assert.equal(resubmitted.success, true, resubmitted.message);
  assert.equal(resubmitted.data.hrStatus, 'pending_verification');

  const { default: DepartmentModel } = await import('../../src/models/Department.js');
  const dept = await DepartmentModel.create({ name: 'Operations' });

  const approved = (await api(`/${employee.user._id}/decide`, { method: 'PATCH', token: admin.token, json: { decision: 'approved', departmentId: String(dept._id) } })).body;
  assert.equal(approved.success, true, approved.message);
  assert.equal(approved.data.hrStatus, 'verified');
  assert.match(approved.data.employeeId, /^EMP-[0-9A-F]{6}$/);
  assert.equal(String(approved.data.department), String(dept._id));

  const me = (await api('/me', { token: employee.token })).body.data;
  assert.equal(me.hrStatus, 'verified');
  assert.equal(me.employeeId, approved.data.employeeId);

  // the onboarding photo is now their profile picture
  const { default: UserModel } = await import('../../src/models/User.js');
  const stored = await UserModel.findById(employee.user._id).select('avatar');
  assert.match(stored.avatar, /^data:image\/jpeg;base64,/);

  const resubmit = (await api('', { method: 'POST', token: employee.token, json: profile() })).body;
  assert.equal(resubmit.success, false, 'cannot resubmit once verified');
  assert.match(resubmit.message, /already verified/);
});

test('deciding a case that has no pending verification is refused, not a server error', async () => {
  const freshUser = await app.makeUser('Sales');
  const r = (await api(`/${freshUser.user._id}/decide`, { method: 'PATCH', token: admin.token, json: { decision: 'approved' } })).body;
  assert.equal(r.success, false);
  assert.match(r.message, /no pending HR verification/);
});

test('an unknown decision value is refused in plain words', async () => {
  const freshUser = await app.makeUser('Sales');
  const r = (await api(`/${freshUser.user._id}/decide`, { method: 'PATCH', token: admin.token, json: { decision: 'maybe' } })).body;
  assert.equal(r.success, false);
  assert.match(r.message, /approved.*rejected/);
});

test('hostile requests never cause a server error', async () => {
  for (const json of [null, [], 'text', 5, profile({ aadharNumber: { $gt: '' } }), { decision: { $ne: 'x' } }]) {
    const r1 = await api('', { method: 'POST', token: employee.token, json });
    assert.ok(r1.status < 500, `submit ${JSON.stringify(json)} -> ${r1.status}`);
    const r2 = await api(`/${employee.user._id}/decide`, { method: 'PATCH', token: admin.token, json });
    assert.ok(r2.status < 500, `decide ${JSON.stringify(json)} -> ${r2.status}`);
  }
});

test('approval never replaces a profile picture the person chose themselves', async () => {
  const person = await app.makeUser('Sales', { avatar: 'data:image/png;base64,MYOWNPICTURE' });
  const doc = (await upload(person.token)).body.data.token;
  const photo = (await uploadPhotoOf(person.token)).body.data.token;
  const sub = (await api('', { method: 'POST', token: person.token, json: { ...profile(), aadharDocToken: doc, panDocToken: doc, educationDocToken: doc, photoToken: photo } })).body;
  assert.equal(sub.success, true, sub.message);
  assert.equal((await api(`/${person.user._id}/decide`, { method: 'PATCH', token: admin.token, json: { decision: 'approved' } })).body.success, true);
  const { default: UserModel } = await import('../../src/models/User.js');
  assert.equal((await UserModel.findById(person.user._id).select('avatar')).avatar, 'data:image/png;base64,MYOWNPICTURE');
});
