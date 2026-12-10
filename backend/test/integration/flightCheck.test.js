import { startDbApp } from './helpers-db.js';
import test, { before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

// backend/src/controllers/flightCheckController.js is a thin proxy to the separate Python service in
// flight-service/ (see its README). These tests never start that real service: they mock the global fetch
// the controller calls through, so they also double as a contract test for the shapes it relies on.

let app;
let sales;
let viewer;

const originalFetch = globalThis.fetch;
let fakeFlightService = null; // (url, init) => Response | throws, or null to pass every call through untouched

before(async () => {
  app = await startDbApp();
  sales = await app.makeUser('Sales');
  viewer = await app.makeUser('Viewer');
});
after(async () => {
  await app.close();
});

beforeEach(() => {
  app.config.flightServiceUrl = 'http://flight-service.test';
  globalThis.fetch = (url, init) => {
    if (String(url).startsWith('http://flight-service.test')) {
      if (!fakeFlightService) throw new Error('no fake flight service installed for this test');
      return fakeFlightService(String(url), init);
    }
    return originalFetch(url, init);
  };
});
afterEach(() => {
  app.config.flightServiceUrl = '';
  fakeFlightService = null;
  globalThis.fetch = originalFetch;
});

const jsonResponse = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

test('when FLIGHT_SERVICE_URL is not set, every route answers "not configured" instead of trying to call it', async () => {
  app.config.flightServiceUrl = '';
  const r = (await app.call('/api/flight-check/search', { method: 'POST', token: sales.token, json: { legs: [] } })).body;
  assert.equal(r.success, false);
  assert.match(r.message, /not configured/i);
});

test('a successful search is relayed as-is under data', async () => {
  const canned = { itineraries: [{ price: 6061 }], count: 1, cheapest: { price: 6061 } };
  fakeFlightService = (url, init) => {
    assert.equal(url, 'http://flight-service.test/flights/search');
    assert.equal(init.method, 'POST');
    assert.deepEqual(JSON.parse(init.body), { legs: [{ date: '2027-01-01', from_airport: 'DEL', to_airport: 'BOM' }] });
    return jsonResponse(200, canned);
  };
  const r = (await app.call('/api/flight-check/search', {
    method: 'POST', token: sales.token, json: { legs: [{ date: '2027-01-01', from_airport: 'DEL', to_airport: 'BOM' }] }
  })).body;
  assert.equal(r.success, true);
  assert.deepEqual(r.data, canned);
});

test('an error from the flight service (e.g. an unknown airport) is relayed as a plain message, not a raw error', async () => {
  fakeFlightService = () => jsonResponse(400, { error: 'InvalidAirportError', message: '"ZZZ" is not a known IATA airport code.' });
  const r = (await app.call('/api/flight-check/search', {
    method: 'POST', token: sales.token, json: { legs: [{ date: '2027-01-01', from_airport: 'ZZZ', to_airport: 'BOM' }] }
  })).body;
  assert.equal(r.success, false);
  assert.equal(r.message, '"ZZZ" is not a known IATA airport code.');
});

test('when the flight service cannot be reached at all, a friendly message is shown instead of a crash', async () => {
  fakeFlightService = () => {
    throw new Error('ECONNREFUSED');
  };
  const r = (await app.call('/api/flight-check/search', {
    method: 'POST', token: sales.token, json: { legs: [{ date: '2027-01-01', from_airport: 'DEL', to_airport: 'BOM' }] }
  })).body;
  assert.equal(r.success, false);
  assert.match(r.message, /could not reach/i);
});

test('compare and calendar are relayed the same way', async () => {
  fakeFlightService = (url) => {
    if (url.endsWith('/flights/compare')) return jsonResponse(200, { pairs: [], ranked_by_cheapest: [] });
    if (url.endsWith('/flights/calendar')) return jsonResponse(200, { days: [], cheapest_day: null });
    throw new Error(`unexpected url ${url}`);
  };
  const compareRes = (await app.call('/api/flight-check/compare', { method: 'POST', token: sales.token, json: { origins: ['DEL'], destinations: ['BOM'], date: '2027-01-01' } })).body;
  assert.equal(compareRes.success, true);
  const calendarRes = (await app.call('/api/flight-check/calendar', { method: 'POST', token: sales.token, json: { from_airport: 'DEL', to_airport: 'BOM', start_date: '2027-01-01', end_date: '2027-01-02' } })).body;
  assert.equal(calendarRes.success, true);
});

test('creating an alert always uses the signed-in user, ignoring any user_id the client sent', async () => {
  fakeFlightService = (url, init) => {
    const sent = JSON.parse(init.body);
    assert.equal(sent.user_id, String(sales.user._id));
    return jsonResponse(200, { id: 'a1', user_id: sent.user_id, target_price: sent.target_price });
  };
  const r = (await app.call('/api/flight-check/alerts', {
    method: 'POST', token: sales.token,
    json: { user_id: 'someone-elses-id', from_airport: 'DEL', to_airport: 'BOM', depart_date: '2027-01-01', target_price: 5000 }
  })).body;
  assert.equal(r.success, true);
  assert.equal(r.data.user_id, String(sales.user._id));
});

test('listing alerts only ever asks for the signed-in user\'s own', async () => {
  fakeFlightService = (url) => {
    assert.equal(url, `http://flight-service.test/flights/alerts/${sales.user._id}`);
    return jsonResponse(200, []);
  };
  const r = (await app.call('/api/flight-check/alerts', { token: sales.token })).body;
  assert.equal(r.success, true);
});

test('deleting an alert passes the signed-in user as the owner to check against', async () => {
  fakeFlightService = (url, init) => {
    assert.equal(url, `http://flight-service.test/flights/alerts/a1?user_id=${sales.user._id}`);
    assert.equal(init.method, 'DELETE');
    return jsonResponse(200, { ok: true });
  };
  const r = (await app.call('/api/flight-check/alerts/a1', { method: 'DELETE', token: sales.token })).body;
  assert.equal(r.success, true);
});

test('someone without the create right for flight_check cannot save an alert', async () => {
  const r = (await app.call('/api/flight-check/alerts', {
    method: 'POST', token: viewer.token,
    json: { from_airport: 'DEL', to_airport: 'BOM', depart_date: '2027-01-01', target_price: 5000 }
  })).body;
  assert.equal(r.success, false);
  assert.match(r.message, /permission denied/i);
});

test('Sales and Ops can search by default (flight_check grants them canCreate out of the box)', async () => {
  fakeFlightService = () => jsonResponse(200, { itineraries: [], count: 0 });
  const r = (await app.call('/api/flight-check/search', { method: 'POST', token: sales.token, json: { legs: [] } })).body;
  assert.equal(r.success, true);
});

test('a Viewer can read but not run a new search, by the same convention as the hotel finder', async () => {
  const r = (await app.call('/api/flight-check/search', { method: 'POST', token: viewer.token, json: { legs: [] } })).body;
  assert.equal(r.success, false);
  assert.match(r.message, /permission denied/i);
});
