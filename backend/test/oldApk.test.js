import { startApp } from './helpers.js';
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The old Android app (an outdated build, source never in this repository, talking to a different server) is gone for good:
// no file in the repository, no link anywhere in the app, nothing served - and an old link answers with what to do instead.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let server;
before(async () => { server = await startApp(); });
after(async () => { await server.close(); });

const SKIP = new Set(['node_modules', '.git', 'dist', 'release', 'coverage']);
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (SKIP.has(e.name) ? [] : e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));

test('an old link to the APK gets "410 Gone" and instructions for the current app, never a download', async () => {
  for (const p of ['/static/7heaven.apk', '/static/7HEAVEN.APK', '/static/anything/else.apk']) {
    const res = await fetch(server.base + p);
    assert.equal(res.status, 410, p);
    assert.match(res.headers.get('content-type'), /text\/html/);
    const body = await res.text();
    assert.match(body, /no longer available/);
    assert.match(body, /Install app/);
    assert.ok(!/octet-stream|android\.package/.test(res.headers.get('content-type')), 'not a file download');
  }
});

test('the server serves nothing else from a downloads folder', async () => {
  const res = await fetch(`${server.base}/static/7heaven.txt`);
  assert.notEqual(res.status, 200);
  assert.ok(!fs.existsSync(path.join(root, 'backend/src/uploads')), 'there is no uploads/downloads folder to serve');
});

test('no Android app file is in the repository, and nothing in the app links to one', () => {
  const files = walk(root);
  assert.deepEqual(files.filter((f) => /\.apk$/i.test(f)), [], 'no .apk file anywhere');
  // the screens and the server (tests excluded: they say what must NOT be there)
  const code = files.filter((f) => /[\\/](frontend[\\/]src|backend[\\/]src)[\\/].*\.(jsx?|css)$/.test(f) && !/\.test\./.test(f));
  for (const f of code) {
    const text = fs.readFileSync(f, 'utf8');
    if (f.endsWith(path.join('backend', 'src', 'server.js'))) continue; // holds the "withdrawn" page itself
    assert.ok(!/7heaven\.apk|\/static\/[^'"`\s]*\.apk|Download Mobile App/i.test(text), `${path.relative(root, f)} links to the old app file`);
  }
});
