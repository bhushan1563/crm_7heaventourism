import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCardText, mergeParsed, completeness } from '../src/utils/cardParser.js';

// The exact text the OCR engine read from the six sample cards in test/fixtures/cards (see scannerOcr.test.js), then harder,
// noisier cases. The parser must keep every email and number, find the company and the person, and invent nothing.

const nums = (p) => p.phones.map((x) => x.number);

test('Indian tour operator: two mobiles + a landline, two emails, company with "Pvt. Ltd.", person and job title', () => {
  const p = parseCardText(`Himalayan Holidays Pvt. Ltd.
Domestic & International Tour Operators

Rajesh Kumar Sharma

Director - Operations

Mob: +91 98765 43210 / +91 98250 11122

Tel: 0265-2345678

Email: rajesh@himalayanholidays.in
info@himalayanholidays.in
www.himalayanholidays.in

12, Alkapuri Society, Vadodara 390007, Gujarat`);
  assert.equal(p.company, 'Himalayan Holidays Pvt. Ltd.');
  assert.equal(p.name, 'Rajesh Kumar Sharma');
  assert.equal(p.designation, 'Director - Operations');
  assert.deepEqual(p.emails, ['rajesh@himalayanholidays.in', 'info@himalayanholidays.in'], 'both, the personal one first');
  assert.deepEqual(nums(p), ['+91 98765 43210', '+91 98250 11122', '0265 2345678']);
  assert.equal(p.phones[0].kind, 'mobile');
  assert.equal(p.phones[2].kind, 'landline');
  assert.equal(p.website, 'www.himalayanholidays.in');
  assert.equal(p.city, 'Vadodara');
  assert.equal(p.pincode, '390007');
  assert.equal(p.country, 'India');
  assert.deepEqual(p.missing, []);
});

test('Dubai company in capitals: landline and mobile, person is not the company', () => {
  const p = parseCardText(`DESERT GOLD TOURISM LLC
Ahmed Al Mansoori

Sales Manager

T: +971 4 123 4567

M: +971 50 123 4567

E: ahmed.m@desertgold.ae

W: www.desertgold.ae

Office 504, Business Bay, Dubai, UAE`);
  assert.equal(p.company, 'DESERT GOLD TOURISM LLC');
  assert.equal(p.name, 'Ahmed Al Mansoori');
  assert.equal(p.designation, 'Sales Manager');
  assert.deepEqual(p.emails, ['ahmed.m@desertgold.ae']);
  assert.deepEqual(nums(p), ['+971 50 123 4567', '+971 4 123 4567'], 'the mobile is the primary number');
  assert.equal(p.website, 'www.desertgold.ae');
  assert.equal(p.city, 'Dubai');
  assert.equal(p.country, 'United Arab Emirates');
});

test('Swiss company: numbers with spaces lost by the OCR are still read as international numbers', () => {
  const p = parseCardText(`Alpine Journeys AG
Anna Mueller

Head of Product

+4144123 4567

+4179 55512 34
anna.mueller@alpinejourneys.ch
www.alpinejourneys.ch

Bahnhofstrasse 21, 8001 Zurich, Switzerland`);
  assert.equal(p.company, 'Alpine Journeys AG');
  assert.equal(p.name, 'Anna Mueller');
  assert.equal(p.designation, 'Head of Product');
  assert.deepEqual(nums(p), ['+41 79 555 12 34', '+41 44 123 45 67']);
  assert.equal(p.country, 'Switzerland');
  assert.equal(p.city, 'Zurich');
});

test('Minimal card: a bare 10-digit mobile, a Gmail address, company with "& Sons"', () => {
  const p = parseCardText(`Priya Nair

Sharma & Sons Travel Agency
9876543210
priya.travels92@gmail.com
Kochi, Kerala`);
  assert.equal(p.name, 'Priya Nair');
  assert.equal(p.company, 'Sharma & Sons Travel Agency');
  assert.deepEqual(p.emails, ['priya.travels92@gmail.com']);
  assert.deepEqual(nums(p), ['+91 98765 43210']);
  assert.equal(p.city, 'Kochi');
});

test('Letterhead with labels: Company:, Contact Person: Mr., a bracketed STD code, two numbers on one line', () => {
  const p = parseCardText(`BLUE LAGOON RESORTS PVT LTD
Calangute Beach Road, Goa 403516
Company: Blue Lagoon Resorts Pvt Ltd
Contact Person: Mr. Anil Desai
Phone: (022) 2456 7890 / 98200 12345
E-mail: reservations@bluelagoon.co.in
Website: www.bluelagoon.co.in`);
  assert.match(p.company, /^blue lagoon resorts pvt ltd$/i);
  assert.equal(p.name, 'Anil Desai');
  assert.deepEqual(nums(p), ['+91 98200 12345', '022 24567890']);
  assert.deepEqual(p.emails, ['reservations@bluelagoon.co.in']);
  assert.equal(p.website, 'www.bluelagoon.co.in');
  assert.equal(p.city, 'Goa');
});

test('Two-column card read as one line, icons read as symbols, a globe read as "@", an "I" read as "l"', () => {
  const p = parseCardText(`Meera lyer © +91 99887 76655
Founder & CEO = meera@coastalescapes.com
= bookings@coastalescapes.com
Coastal Escapes Travel Co. @ coastalescapes.com
o Fort, Mumbai 400001`);
  assert.equal(p.name, 'Meera Iyer');
  assert.equal(p.designation, 'Founder & CEO');
  assert.equal(p.company, 'Coastal Escapes Travel Co.');
  assert.deepEqual(p.emails, ['meera@coastalescapes.com', 'bookings@coastalescapes.com']);
  assert.deepEqual(nums(p), ['+91 99887 76655']);
  assert.equal(p.city, 'Mumbai');
});

test('emails broken up by OCR are repaired: spaces, [at], (dot), a © for the @', () => {
  const p = parseCardText(`john . doe @ gmail . com
sales [at] acmetours [dot] in
info©holidayhub.co.in
E-mail : Contact@ABC-Travels.COM.`);
  assert.deepEqual(p.emails.sort(), ['contact@abc-travels.com', 'info@holidayhub.co.in', 'john.doe@gmail.com', 'sales@acmetours.in']);
});

test('every kind of phone number: Indian mobile in four spellings, landlines, toll-free, international, WhatsApp; fax and pin codes ignored', () => {
  const p = parseCardText(`Mob: 98765-43210
Cell: 09876543211
M: 91 98765 43212
+91-9876543213
Tel: (079) 2657 8899
Ph: 022 24567890
Toll free: 1800 123 4567
Whatsapp: +91 90000 11111
Fax: 079-26578800
Tel: +44 20 7946 0958
Mobile: +65 9123 4567
Ahmedabad 380015`);
  const n = nums(p);
  for (const expected of ['+91 98765 43210', '+91 98765 43211', '+91 98765 43212', '+91 98765 43213', '079 26578899', '022 24567890', '1800 123 4567', '+91 90000 11111', '+44 20 7946 0958', '+65 9123 4567']) {
    assert.ok(n.includes(expected), `missing ${expected} in ${JSON.stringify(n)}`);
  }
  assert.ok(!n.some((x) => x.includes('26578800')), 'a fax number is not a contact number');
  assert.ok(!n.some((x) => /380015/.test(x)), 'a pin code is not a phone number');
  assert.equal(p.phones.find((x) => x.number === '+91 90000 11111').kind, 'whatsapp');
  assert.equal(p.phones.find((x) => x.number === '1800 123 4567').kind, 'tollfree');
});

test('a date, GST number, street number and year are not phone numbers', () => {
  const p = parseCardText(`Sunrise Travels Pvt Ltd
GSTIN: 24ABCDE1234F1Z5
Est. 1998   Date: 12/03/2024
Shop 12, 4th Floor, Main Road
Call 98765 43210`);
  assert.deepEqual(nums(p), ['+91 98765 43210']);
});

test('nothing is invented: a card with no email, phone or company comes back empty, not with placeholders', () => {
  const p = parseCardText('Welcome\nHave a nice day');
  assert.deepEqual(p.emails, []);
  assert.deepEqual(p.phones, []);
  assert.equal(p.company, '');
  assert.equal(p.name, '');
  assert.equal(p.city, '');
  assert.equal(p.country, '');
  assert.deepEqual(p.missing, ['name', 'company', 'email', 'phone']);
  assert.deepEqual(parseCardText(''), parseCardText('   \n  '));
});

test('no company on the card: it is read from the email domain and marked as a guess; free mail providers are never used', () => {
  const a = parseCardText('Ravi Menon\nravi@bluehorizontours.in\n+91 99999 88888');
  assert.equal(a.company, 'Bluehorizon Tours');
  assert.deepEqual(a.guessed, ['company']);
  const b = parseCardText('Ravi Menon\nravi.menon@gmail.com\n+91 99999 88888');
  assert.equal(b.company, '');
  assert.deepEqual(b.guessed, []);
});

test('a brand and its legal suffix on separate lines are one company name', () => {
  const p = parseCardText(`SUNSHINE
TRAVELS PVT LTD
Kiran Patel
Proprietor
9898989898`);
  assert.equal(p.company, 'SUNSHINE TRAVELS PVT LTD');
  assert.equal(p.name, 'Kiran Patel');
  assert.equal(p.designation, 'Proprietor');
});

test('two readings of the same image are merged: every email and number from both, no duplicates', () => {
  const a = parseCardText('Acme Tours Pvt Ltd\nRaj Shah\nraj@acmetours.in\n+91 98765 43210');
  const b = parseCardText('Raj Shah\ninfo@acmetours.in\n98765 43210\n0265 2345678');
  const m = mergeParsed(a, b);
  assert.deepEqual(m.emails.sort(), ['info@acmetours.in', 'raj@acmetours.in']);
  assert.deepEqual(nums(m).sort(), ['+91 98765 43210', '0265 2345678']);
  assert.equal(m.company, 'Acme Tours Pvt Ltd');
  assert.ok(completeness(m) >= Math.max(completeness(a), completeness(b)));
});

test('hostile / odd input never throws and never loops', () => {
  for (const input of [null, undefined, 5, {}, '@@@@', '+++++', '1'.repeat(5000), 'a@'.repeat(2000), '\n'.repeat(1000), '📞📞📞', '(((((((((', 'x'.repeat(100000)]) {
    assert.doesNotThrow(() => parseCardText(input));
  }
});

test('OCR noise on numbers: a stray extra digit is dropped, a truncated Indian number is rejected, nothing is half-kept', () => {
  const a = parseCardText('Mob: +91 98765432107 +9 98250 ma');
  assert.deepEqual(nums(a), ['+91 98765 43210']);
  const b = parseCardText('Call +91 9876543');
  assert.deepEqual(nums(b), [], 'seven digits after +91 is not a number');
});

test('when two readings disagree about the company, the one that matches the email domain wins', () => {
  const a = parseCardText('an Holidays Pvt. Ltd\nRajesh Kumar Sharma\ninfo@himalayanholidays.in');
  const b = parseCardText('Himalayan Holidays Pvt. Ltd.\nRajesh Kumar Sharma\nrajesh@himalayanholidays.in');
  assert.equal(mergeParsed(a, b).company, 'Himalayan Holidays Pvt. Ltd.');
  assert.equal(mergeParsed(b, a).company, 'Himalayan Holidays Pvt. Ltd.');
});

test('letters the OCR leaves after a company name are trimmed, real suffixes are kept', () => {
  assert.equal(parseCardText('Coastal Escapes Travel Co. RS\nMeera Iyer\n9988776655').company, 'Coastal Escapes Travel Co.');
  assert.equal(parseCardText('Alpine Journeys AG\nAnna Mueller\n+41 79 555 12 34').company, 'Alpine Journeys AG');
  assert.equal(parseCardText('Sunrise Holdings LLP\nKiran Patel\n9898989898').company, 'Sunrise Holdings LLP');
});

test('a final dot read as a space at the end of the line is put back: "name@company in", "name@company co in"', () => {
  assert.deepEqual(parseCardText('Email: rajesh@himalayanholidays in').emails, ['rajesh@himalayanholidays.in']);
  assert.deepEqual(parseCardText('E-mail: reservations@bluelagoon co in').emails, ['reservations@bluelagoon.co.in']);
  assert.deepEqual(parseCardText('info@abctravels com.').emails, ['info@abctravels.com']);
  // ordinary words after an address are not swallowed
  assert.deepEqual(parseCardText('write to info@abctravels.com in the morning').emails, ['info@abctravels.com']);
  assert.deepEqual(parseCardText('contact me@x in case of doubt').emails, []);
});

test('a one-letter name before the @ is an OCR fragment, not an address', () => {
  assert.deepEqual(parseCardText('E: ahmed m@desertgold ae').emails, []);
  assert.deepEqual(parseCardText('E: a.b@desertgold.ae').emails, ['a.b@desertgold.ae']);
});

test('a job title is kept only as far as it is made of real title words: garbled words are dropped, real titles are untouched', () => {
  const title = (line) => parseCardText(`Rajesh Kumar Sharma\n${line}\nraj@acme.in`).designation;
  assert.equal(title('Director - Operations'), 'Director - Operations');
  assert.equal(title('Founder & CEO'), 'Founder & CEO');
  assert.equal(title('Head of Product'), 'Head of Product');
  assert.equal(title('Senior Travel Consultant'), 'Senior Travel Consultant');
  assert.equal(title('General Manager - Sales & Marketing'), 'General Manager - Sales & Marketing');
  assert.equal(title('Director - § Yperabons'), 'Director');
  assert.equal(title('Manager Xqzvk'), 'Manager');
});
