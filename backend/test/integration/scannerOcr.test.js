import { startDbApp, photoForm } from './helpers-db.js';
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The card scanner end to end: a real picture of a visiting card goes through the real endpoint and the real OCR engine, and the
// contact details must come out right - every email, every phone number, the company and the person. The pictures are in
// test/fixtures/cards (made by scripts/make-card-fixtures.mjs: Indian, Dubai, Swiss, dark, minimal, letterhead and two-column
// layouts, plus tilted / blurred / dim "photo" versions).

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../fixtures/cards');
const dataUrl = (name) => `data:image/png;base64,${fs.readFileSync(path.join(dir, `${name}.png`)).toString('base64')}`;
const numbers = (d) => d.phones.map((p) => p.number);

let app;
let admin;
before(async () => { app = await startDbApp(); admin = await app.makeUser('Admin'); });
after(async () => { await app.close(); });

const scan = async (json, token = admin.token) => (await app.call('/api/scanner/process', { method: 'POST', token, json })).body;

test('an Indian tour operator: both mobiles and the landline, both emails, the company, the person and their job title', async () => {
  const r = await scan({ image: dataUrl('india-dmc') });
  assert.equal(r.success, true, r.message);
  const d = r.data;
  assert.deepEqual(d.emails, ['rajesh@himalayanholidays.in', 'info@himalayanholidays.in']);
  assert.deepEqual(numbers(d), ['+91 98765 43210', '+91 98250 11122', '0265 2345678']);
  assert.equal(d.companyName, 'Himalayan Holidays Pvt. Ltd.');
  assert.equal(d.guestNames, 'Rajesh Kumar Sharma');
  assert.equal(d.designation, 'Director - Operations');
  assert.equal(d.city, 'Vadodara');
  assert.equal(d.country, 'India');
  assert.equal(d.website, 'www.himalayanholidays.in');
  // the old single-value fields still carry the best of each, for the forms that use them
  assert.equal(d.email, 'rajesh@himalayanholidays.in');
  assert.equal(d.contactNumber, '+91 98765 43210');
  assert.deepEqual(d.missing, []);
});

test('a Dubai company in capitals: the mobile is the main number and the office line is kept too', async () => {
  const d = (await scan({ image: dataUrl('dubai-llc') })).data;
  assert.equal(d.companyName, 'DESERT GOLD TOURISM LLC');
  assert.equal(d.guestNames, 'Ahmed Al Mansoori');
  assert.deepEqual(d.emails, ['ahmed.m@desertgold.ae']);
  assert.deepEqual(numbers(d), ['+971 50 123 4567', '+971 4 123 4567']);
  assert.equal(d.country, 'United Arab Emirates');
});

test('a Swiss card: international numbers whose spaces the OCR lost are still read', async () => {
  const d = (await scan({ image: dataUrl('swiss-ag') })).data;
  assert.equal(d.companyName, 'Alpine Journeys AG');
  assert.equal(d.guestNames, 'Anna Mueller');
  assert.deepEqual(d.emails, ['anna.mueller@alpinejourneys.ch']);
  assert.deepEqual(numbers(d), ['+41 79 555 12 34', '+41 44 123 45 67']);
});

test('a letterhead with "Company:" / "Contact Person:" labels and a landline in brackets', async () => {
  const d = (await scan({ image: dataUrl('letterhead') })).data;
  assert.match(d.companyName, /^blue lagoon resorts pvt ltd$/i);
  assert.equal(d.guestNames, 'Anil Desai');
  assert.deepEqual(d.emails, ['reservations@bluelagoon.co.in']);
  assert.deepEqual(numbers(d), ['+91 98200 12345', '022 24567890']);
});

test('a two-column card with icons: both emails, the person and the company are separated correctly', async () => {
  const d = (await scan({ image: dataUrl('icons-twocol') })).data;
  assert.equal(d.guestNames, 'Meera Iyer');
  assert.equal(d.companyName, 'Coastal Escapes Travel Co.');
  assert.deepEqual(d.emails, ['meera@coastalescapes.com', 'bookings@coastalescapes.com']);
  assert.deepEqual(numbers(d), ['+91 99887 76655']);
});

test('a minimal card with a bare 10-digit number and a Gmail address', async () => {
  const d = (await scan({ image: dataUrl('minimal-gmail') })).data;
  assert.equal(d.guestNames, 'Priya Nair');
  assert.equal(d.companyName, 'Sharma & Sons Travel Agency');
  assert.deepEqual(d.emails, ['priya.travels92@gmail.com']);
  assert.deepEqual(numbers(d), ['+91 98765 43210']);
});

test('a tilted, blurred, dim photo: still every email and number when the untouched photo is sent along with the cleaned-up one', async () => {
  const d = (await scan({ image: dataUrl('photo-india-tilted'), originalImage: dataUrl('photo-india-tilted') })).data;
  assert.equal(d.companyName, 'Himalayan Holidays Pvt. Ltd.');
  assert.equal(d.guestNames, 'Rajesh Kumar Sharma');
  assert.deepEqual(d.emails.slice().sort(), ['info@himalayanholidays.in', 'rajesh@himalayanholidays.in']);
  for (const n of ['+91 98765 43210', '+91 98250 11122', '0265 2345678']) assert.ok(numbers(d).includes(n), `${n} in ${JSON.stringify(numbers(d))}`);
});

test('a file upload (multipart) is read the same way as a pasted image', async () => {
  const form = photoForm({ image: fs.readFileSync(path.join(dir, 'letterhead.png')) });
  const r = (await app.call('/api/scanner/process', { method: 'POST', token: admin.token, form })).body;
  assert.equal(r.success, true, r.message);
  assert.deepEqual(r.data.emails, ['reservations@bluelagoon.co.in']);
});

test('nothing is made up: a picture with no text says so, and text with no contact details gives empty fields, not placeholders', async () => {
  const blank = await scan({ image: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==' });
  assert.equal(blank.success, false);
  assert.match(blank.message, /No readable text|could not|failed to read/i);

  const text = await scan({ text: 'Thank you for visiting.\nSee you again soon.' });
  assert.equal(text.success, true);
  assert.deepEqual([text.data.email, text.data.phone, text.data.companyName, text.data.guestNames, text.data.city, text.data.country], ['', '', '', '', '', '']);
  assert.deepEqual(text.data.missing, ['name', 'company', 'email', 'phone']);
  assert.match(text.message, /no name, company, email address or phone number could be found/);
});

test('only someone who may use the scanner can scan, and an image that is not an image is refused in words', async () => {
  const denied = (await app.call('/api/scanner/process', { method: 'POST', json: { text: 'x' } }));
  assert.equal(denied.status, 401);
  const viewer = await app.makeUser('Viewer');
  const r = await scan({ text: 'Raj Shah\nraj@acme.in' }, viewer.token);
  assert.equal(r.success, false);
  assert.match(r.message, /Permission Denied|Access Denied/);
  const other = (await app.makeUser('Admin')).token; // the scanner allows 12 scans a minute per person, and this file has used most of the first admin's
  const garbage = await scan({ image: 'data:image/png;base64,AAAA' }, other);
  assert.equal(garbage.success, false);
  assert.match(garbage.message, /not a readable picture/);
  const notAPicture = await scan({ image: `data:image/png;base64,${Buffer.from('this is plainly a text file, not a picture at all').toString('base64')}` }, other);
  assert.match(notAPicture.message, /not a readable picture/);
  // a damaged picture (right header, cut short) fails only its own scan - the server carries on and the next scan works
  const png = fs.readFileSync(path.join(dir, 'letterhead.png'));
  const damaged = await scan({ image: `data:image/png;base64,${png.subarray(0, 900).toString('base64')}` }, other);
  assert.equal(damaged.success, false);
  const next = await scan({ text: 'Raj Shah\nraj@acme.in\n9876543210' }, other);
  assert.equal(next.success, true);
  assert.deepEqual(next.data.emails, ['raj@acme.in']);
});
