import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { runProcess } from './runProcess.js';
import { fileURLToPath } from 'node:url';
import { MongoMemoryServer } from 'mongodb-memory-server-core';
import { MongoClient } from 'mongodb';

// The copies kept on the owner's own computer must be provably complete: made by the real backup tool from a real database, then
// checked by scripts/check-backup.mjs, which must also notice a damaged, shortened or incomplete copy.

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
let mongod; let work;
before(async () => {
  mongod = await MongoMemoryServer.create({ instance: { launchTimeout: 60000 } });
  const client = await MongoClient.connect(mongod.getUri());
  const db = client.db('crm');
  await db.collection('guests').insertMany(Array.from({ length: 120 }, (_, i) => ({ srNo: `SR-${i}`, name: `Guest ${i}`, at: new Date(1700000000000 + i) })));
  await db.collection('media').insertOne({ token: 'x', data: crypto.randomBytes(50000) });
  await client.close();
  work = fs.mkdtempSync(path.join(os.tmpdir(), 'backup-check-'));
});
after(async () => { await mongod?.stop(); if (work) fs.rmSync(work, { recursive: true, force: true }); });

const node = (script, ...args) => runProcess(process.execPath, [path.join(repo, 'scripts', script), ...args], {
  timeoutMs: 120000, env: { ...process.env, MONGODB_URI: mongod.getUri('crm'), ENV_FILE: path.join(work, 'none.env'), DNS_SERVERS: '' }
});

test('a backup made by the real tool checks out; the same copy damaged in any way is caught', async () => {
  const dir = path.join(work, 'backups');
  const made = (await node('backup-db.mjs', '--dir', dir, '--keep', '5'));
  assert.equal(made.status, 0, made.stdout + made.stderr);
  const folder = fs.readdirSync(dir).find((f) => /^\d{4}-/.test(f));

  const good = (await node('check-backup.mjs', path.join(dir, folder)));
  assert.equal(good.status, 0, good.stdout + good.stderr);
  assert.match(good.stdout, /GOOD: 121 documents in 2 collections/);
  assert.match(good.stdout, /All 1 backup\(s\) are complete and readable/);
  const parent = (await node('check-backup.mjs', dir)); // a folder of backups checks every backup inside it
  assert.equal(parent.status, 0, parent.stdout + parent.stderr);

  // damage 1: a file cut short (a download that stopped half way)
  const copy = path.join(work, 'cut');
  fs.cpSync(path.join(dir, folder), copy, { recursive: true });
  const media = path.join(copy, 'media.jsonl.gz');
  fs.writeFileSync(media, fs.readFileSync(media).subarray(0, 100));
  const cut = (await node('check-backup.mjs', copy));
  assert.equal(cut.status, 1);
  assert.match(cut.stdout, /PROBLEM\s+media: the file is damaged or cut short/);

  // damage 2: a file missing
  fs.rmSync(path.join(copy, 'guests.jsonl.gz'));
  assert.match((await node('check-backup.mjs', copy)).stdout, /guests: the file guests\.jsonl\.gz is missing/);

  // damage 3: documents missing from an otherwise valid file
  const short = path.join(work, 'short');
  fs.cpSync(path.join(dir, folder), short, { recursive: true });
  const lines = zlib.gunzipSync(fs.readFileSync(path.join(short, 'guests.jsonl.gz'))).toString('utf8').trim().split('\n');
  fs.writeFileSync(path.join(short, 'guests.jsonl.gz'), zlib.gzipSync(`${lines.slice(0, 100).join('\n')}\n`));
  const fewer = (await node('check-backup.mjs', short));
  assert.equal(fewer.status, 1);
  assert.match(fewer.stdout, /guests: 100 documents in the file but the backup says 120 were saved/);

  // damage 4: a line that is not a document
  const junk = path.join(work, 'junk');
  fs.cpSync(path.join(dir, folder), junk, { recursive: true });
  fs.writeFileSync(path.join(junk, 'guests.jsonl.gz'), zlib.gzipSync('{"_id":{"$oid":"64b7f0c8a1b2c3d4e5f60718"}}\nthis is not json\n'));
  assert.equal((await node('check-backup.mjs', junk)).status, 1);

  // nothing to check / not found: refused in words
  assert.equal((await node('check-backup.mjs')).status, 2);
  assert.equal((await node('check-backup.mjs', path.join(work, 'nope'))).status, 2);
  const empty = path.join(work, 'empty'); fs.mkdirSync(empty);
  assert.equal((await node('check-backup.mjs', empty)).status, 2);
});
