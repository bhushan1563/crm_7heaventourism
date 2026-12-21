import { startDbApp } from './helpers-db.js';
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';

// A tiny fake SMTP server records who each message was addressed to, so the test proves the decision email really
// goes out over SMTP to the person - without sending anything anywhere.

let app;
let smtp;
let smtpPort;
const received = [];

const startFakeSmtp = () =>
  new Promise((resolve) => {
    const server = net.createServer((socket) => {
      let data = false;
      let buffer = '';
      let current = { to: [], body: '' };
      socket.write('220 fake ESMTP\r\n');
      socket.on('data', (chunk) => {
        buffer += chunk.toString('utf8');
        while (buffer.length) {
          if (data) {
            // The end-of-message marker can arrive split across two network chunks, so look for it in everything
            // received so far for this message, not just in the latest chunk.
            current.body += buffer;
            buffer = '';
            const end = ('\r\n' + current.body).indexOf('\r\n.\r\n');
            if (end === -1) return;
            const marker = end; // position inside ('\r\n' + body)
            const full = '\r\n' + current.body;
            current.body = full.slice(2, marker);
            buffer = full.slice(marker + 5);
            data = false;
            received.push(current);
            current = { to: [], body: '' };
            socket.write('250 queued\r\n');
            continue;
          }
          const nl = buffer.indexOf('\r\n');
          if (nl === -1) return;
          const line = buffer.slice(0, nl);
          buffer = buffer.slice(nl + 2);
          if (/^(EHLO|HELO)/i.test(line)) socket.write('250 hello\r\n');
          else if (/^RCPT TO/i.test(line)) { current.to.push(line.match(/<(.+)>/)[1]); socket.write('250 ok\r\n'); }
          else if (/^DATA/i.test(line)) { data = true; socket.write('354 go\r\n'); }
          else if (/^QUIT/i.test(line)) { socket.write('221 bye\r\n'); socket.end(); }
          else socket.write('250 ok\r\n');
        }
      });
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });

before(async () => {
  app = await startDbApp();
  smtp = await startFakeSmtp();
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
