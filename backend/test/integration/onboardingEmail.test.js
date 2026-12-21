import { startDbApp } from './helpers-db.js';
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startFakeSmtp } from './fakeSmtp.js';

// A tiny fake SMTP server records who each message was addressed to, so the test proves the decision email really
// goes out over SMTP to the person - without sending anything anywhere.

let app;
let smtp;
let smtpPort;
const received = [];

before(async () => {
  app = await startDbApp();
  smtp = await startFakeSmtp(received);
  smtpPort = smtp.address().port;
  const { default: HrSettingsModel, HR_SETTINGS_KEY } = await import('../../src/models/HrSettings.js');
  await HrSettingsModel.findOneAndUpdate(
    { key: HR_SETTINGS_KEY },
    { key: HR_SETTINGS_KEY, smtp: { host: '127.0.0.1', port: smtpPort, secure: false, user: '', pass: '', fromAddress: 'hr@test.local', fromName: '7Heaven' } },
    { upsert: true }
  );
});
after(async () => {
  await new Promise((resolve) => smtp.close(resolve));
  await app.close();
});

const waitForMail = async (count) => {
  for (let i = 0; i < 200 && received.length < count; i++) await new Promise((resolve) => setTimeout(resolve, 50));
};

test('approving or rejecting an onboarding emails the person at their personal address', async () => {
  const { default: UserModel } = await import('../../src/models/User.js');
  const admin = await app.makeUser('Admin');
  const employee = await app.makeUser('Sales', {
    hrStatus: 'pending_verification',
    hrProfile: { personalEmail: 'asha.personal@example.com', submittedAt: new Date() }
  });

  const approved = (await app.call(`/api/hr/onboarding/${employee.user._id}/decide`, { method: 'PATCH', token: admin.token, json: { decision: 'approved' } })).body;
  assert.equal(approved.success, true);
  await waitForMail(1);
  assert.equal(received.length, 1, 'one email was sent');
  assert.deepEqual(received[0].to, ['asha.personal@example.com']);
  assert.match(received[0].body, /approved/i);

  await UserModel.updateOne({ _id: employee.user._id }, { hrStatus: 'pending_verification' });
  await app.call(`/api/hr/onboarding/${employee.user._id}/decide`, { method: 'PATCH', token: admin.token, json: { decision: 'rejected', reason: 'PAN photo is blurry.' } });
  await waitForMail(2);
  assert.equal(received.length, 2);
  assert.match(received[1].body, /blurry/);
});

test('a notification email address chosen by the employee wins over their personal one', async () => {
  const admin = await app.makeUser('Admin');
  const employee = await app.makeUser('Ops', {
    hrStatus: 'pending_verification',
    notificationEmail: 'chosen@example.com',
    hrProfile: { personalEmail: 'other@example.com', submittedAt: new Date() }
  });
  const before = received.length;
  await app.call(`/api/hr/onboarding/${employee.user._id}/decide`, { method: 'PATCH', token: admin.token, json: { decision: 'approved' } });
  await waitForMail(before + 1);
  assert.deepEqual(received[before].to, ['chosen@example.com']);
});
