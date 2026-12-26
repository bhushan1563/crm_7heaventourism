import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { runProcess } from './runProcess.js';
import { fileURLToPath } from 'node:url';
import { MongoMemoryServer } from 'mongodb-memory-server-core';
import { MongoClient } from 'mongodb';

// deploy/migrate-to-local-mongo.sh is what the owner runs on the server. Docker and PM2 do not exist here, so they are replaced by
// small stand-ins, but everything else is the real thing: the real script, the real copy-and-prove tool, the real backup tool and two
// real databases (one playing Atlas, one playing the MongoDB on the server). The cases that matter most are the failures: the app
// must come back on Atlas, with its connection line untouched, whenever something is not exactly right.

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../../..');
const script = path.join(repo, 'deploy/migrate-to-local-mongo.sh');
const bash = process.env.BASH || 'bash';
const haveBash = spawnSync(bash, ['-c', 'echo ok'], { encoding: 'utf8' }).stdout?.trim() === 'ok';

let atlas; let local;
let atlasUri; let localUri;
let work;

before(async () => {
  if (!haveBash) return;
  atlas = await MongoMemoryServer.create({ instance: { launchTimeout: 60000 } });
  local = await MongoMemoryServer.create({ instance: { launchTimeout: 60000 } });
  atlasUri = atlas.getUri('crm');
  localUri = local.getUri('crm');
  work = fs.mkdtempSync(path.join(os.tmpdir(), 'migrate-test-'));
});
after(async () => {
  await Promise.all([atlas?.stop(), local?.stop()]);
  if (work) fs.rmSync(work, { recursive: true, force: true });
});

const seedAtlas = async () => {
  const client = await MongoClient.connect(atlasUri);
  const db = client.db('crm');
  await db.dropDatabase();
  await db.collection('guests').createIndex({ srNo: 1 }, { unique: true });
  await db.collection('guests').insertMany(Array.from({ length: 250 }, (_, i) => ({ srNo: `SR-${i}`, name: `Guest ${i}`, created: new Date(1700000000000 + i * 1000) })));
  await db.collection('media').insertOne({ token: 't1', data: crypto.randomBytes(300 * 1024) });
  await client.close();
};

/** A fake server: an app folder with a .env, and stand-ins for pm2 / curl / sleep that record what was asked of them. */
const makeServer = (name, { envUri = atlasUri, failHealthOnNew = false } = {}) => {
  const root = path.join(work, name);
  const appDir = path.join(root, 'app');
  const bin = path.join(root, 'bin');
  fs.mkdirSync(path.join(appDir, 'backend'), { recursive: true });
  fs.mkdirSync(bin, { recursive: true });
  const envFile = path.join(appDir, 'backend/.env');
  fs.writeFileSync(envFile, `PORT=5999\nJWT_SECRET=keep-me\nMONGODB_URI=${envUri}\nCHAT_ENCRYPTION_KEY=keep-me-too\n`);
  const calls = path.join(root, 'calls.log');
  fs.writeFileSync(path.join(bin, 'pm2'), `#!/usr/bin/env bash\necho "pm2 $*" >> "${calls.replace(/\\/g, '/')}"\n`, { mode: 0o755 });
  fs.writeFileSync(path.join(bin, 'sleep'), '#!/usr/bin/env bash\nexit 0\n', { mode: 0o755 });
  // the app is "healthy" unless told otherwise: with failHealthOnNew it is unhealthy exactly while .env points at the new database
  fs.writeFileSync(path.join(bin, 'curl'), `#!/usr/bin/env bash
if [ "${failHealthOnNew ? 1 : 0}" = 1 ] && grep -q "^MONGODB_URI=${localUri.replace(/[/.?&]/g, '.')}" "${envFile.replace(/\\/g, '/')}"; then exit 22; fi
echo '{"status":"healthy","database":"connected"}'
`, { mode: 0o755 });
  return { root, appDir, bin, envFile, calls, backups: path.join(root, 'backups') };
};

const posix = (p) => p.replace(/\\/g, '/'); // the server is Linux; this keeps the test paths in its style on Windows too
const run = (server, args, { input = '', extra = {} } = {}) => runProcess(bash, [script, ...args], {
  input,
  timeoutMs: 240000,
  env: {
    ...process.env,
    PATH: `${server.bin}${path.delimiter}${process.env.PATH}`,
    MIGRATE_TEST_MODE: '1', MIGRATE_TEST_TARGET_URI: localUri,
    APP_DIR: posix(server.appDir), ENV_FILE: posix(server.envFile), MIGRATE_SCRIPTS_DIR: posix(path.join(repo, 'scripts')),
    BACKUP_DIR: posix(server.backups), ATLAS_BACKUP_DIR: posix(path.join(server.root, 'atlas-final')), CRED_FILE: posix(path.join(server.root, 'creds')), LOG_FILE: posix(path.join(server.root, 'migrate.log')), MIGRATE_CONNECT_TIMEOUT_MS: '2500',
    ...extra
  }
});
const envLine = (server) => fs.readFileSync(server.envFile, 'utf8').split('\n').find((l) => l.startsWith('MONGODB_URI='));
const calls = (server) => (fs.existsSync(server.calls) ? fs.readFileSync(server.calls, 'utf8').trim().split('\n') : []);
const count = async (uri, db, coll) => { const c = await MongoClient.connect(uri); try { return await c.db(db).collection(coll).countDocuments(); } finally { await c.close(); } };

test('the script is valid bash and refuses a missing or unknown command', { skip: !haveBash }, async () => {
  assert.equal((await runProcess(bash, ['-n', script])).status, 0);
  const none = await runProcess(bash, [script], { env: { ...process.env, MIGRATE_TEST_MODE: '1' } });
  assert.equal(none.status, 2);
  const unknown = await runProcess(bash, [script, 'explode'], { env: { ...process.env, MIGRATE_TEST_MODE: '1' } });
  assert.equal(unknown.status, 2);
});

test('check reads Atlas and reports what it holds, changing nothing', { skip: !haveBash }, async () => {
  await seedAtlas();
  const server = makeServer('check');
  const before = fs.readFileSync(server.envFile, 'utf8');
  const r = (await run(server, ['check']));
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /currently uses Atlas, database "crm"/);
  assert.match(r.stdout, /guests\s+250 documents/);
  assert.match(r.stdout, /TOTAL 2 collections, 251 documents/);
  assert.equal(fs.readFileSync(server.envFile, 'utf8'), before, '.env untouched');
  assert.deepEqual(calls(server), [], 'the app was not touched');
});

test('cancelling the question changes nothing and does not stop the app', { skip: !haveBash }, async () => {
  await seedAtlas();
  const server = makeServer('cancel');
  const r = (await run(server, ['cutover'], { input: 'no\n' }));
  assert.equal(r.status, 0);
  assert.match(r.stdout, /Cancelled\. Nothing was changed/);
  assert.deepEqual(calls(server), []);
  assert.match(envLine(server), new RegExp(atlasUri.replace(/[.?]/g, '\\$&')));
});

test('the real move: stop, back up Atlas, copy, prove, switch, healthy, back up the new one; the old line is saved', { skip: !haveBash }, async () => {
  await seedAtlas();
  const server = makeServer('happy');
  const r = (await run(server, ['cutover', '--yes']));
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /IDENTICAL: all 251 documents in 2 collections/);
  assert.match(r.stdout, /the app is healthy and uses the database on this server/);
  assert.match(r.stdout, /DONE\. The app now uses the database on this server/);

  assert.equal(envLine(server), `MONGODB_URI=${localUri}`, 'the app now points at the new database');
  const env = fs.readFileSync(server.envFile, 'utf8');
  assert.match(env, /JWT_SECRET=keep-me\n/);
  assert.match(env, /CHAT_ENCRYPTION_KEY=keep-me-too\n/, 'the other settings (including the chat key) are untouched');
  const saved = fs.readdirSync(path.dirname(server.envFile)).filter((f) => f.startsWith('.env.before-local-mongo-'));
  assert.equal(saved.length, 1);
  assert.match(fs.readFileSync(path.join(path.dirname(server.envFile), saved[0]), 'utf8'), new RegExp(`MONGODB_URI=${atlasUri.replace(/[.?]/g, '\\$&')}`), 'the old Atlas line is kept');

  const order = calls(server);
  assert.match(order[0], /^pm2 stop 7heaven-crm/);
  assert.match(order[1], /^pm2 restart 7heaven-crm/);
  assert.equal(order.length, 2);

  assert.equal(await count(localUri, 'crm', 'guests'), 250);
  assert.equal(await count(localUri, 'crm', 'media'), 1);
  assert.equal(await count(atlasUri, 'crm', 'guests'), 250, 'Atlas was not changed');
  const atlasBackups = fs.readdirSync(path.join(server.root, 'atlas-final')).filter((f) => /^\d{4}-/.test(f));
  assert.equal(atlasBackups.length, 1, 'a backup of Atlas taken before the move, in a folder the daily clean-up never touches');
  const manifest = JSON.parse(fs.readFileSync(path.join(server.root, 'atlas-final', atlasBackups[0], 'manifest.json'), 'utf8'));
  assert.equal(manifest.collections.guests, 250);
  assert.equal(fs.readdirSync(server.backups).filter((f) => /^\d{4}-/.test(f)).length, 1, 'and a first daily backup of the NEW database');
});

test('if the app is not healthy on the new database, the old connection is put back and the app restarted on Atlas', { skip: !haveBash }, async () => {
  await seedAtlas();
  const server = makeServer('unhealthy', { failHealthOnNew: true });
  const original = fs.readFileSync(server.envFile, 'utf8');
  const r = (await run(server, ['cutover', '--yes']));
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stderr + r.stdout, /did not become healthy on the new database\. Switching back to Atlas/);
  assert.equal(fs.readFileSync(server.envFile, 'utf8'), original, '.env is exactly as it was: the app is back on Atlas');
  const order = calls(server);
  assert.match(order[0], /^pm2 stop/);
  assert.equal(order.filter((c) => /^pm2 restart/.test(c)).length, 2, 'restarted for the new database, then again after switching back');
});

test('if the copy cannot be made (new database unreachable), nothing is switched and the app is started again on Atlas', { skip: !haveBash }, async () => {
  await seedAtlas();
  const server = makeServer('unreachable');
  const original = fs.readFileSync(server.envFile, 'utf8');
  const r = (await run(server, ['cutover', '--yes'], { extra: { MIGRATE_TEST_TARGET_URI: 'mongodb://127.0.0.1:1/crm' } }));
  assert.equal(r.status, 1);
  assert.match(r.stdout + r.stderr, /NOT switching\. Starting the app again on Atlas/);
  assert.equal(fs.readFileSync(server.envFile, 'utf8'), original);
  const order = calls(server);
  assert.match(order[0], /^pm2 stop/);
  assert.match(order[order.length - 1], /^pm2 restart/);
  assert.equal(await count(atlasUri, 'crm', 'guests'), 250, 'Atlas is as it was');
});

test('if the backup of Atlas cannot be written, the move stops before copying and the app is started again', { skip: !haveBash }, async () => {
  await seedAtlas();
  const server = makeServer('nobackup');
  fs.writeFileSync(path.join(server.root, 'atlas-final'), 'a file where the backup folder should be'); // makes the backup folder impossible to create
  const r = (await run(server, ['cutover', '--yes']));
  assert.equal(r.status, 1);
  assert.match(r.stdout + r.stderr, /NOT continuing\. Starting the app again on Atlas/);
  assert.match(envLine(server), new RegExp(atlasUri.replace(/[.?]/g, '\\$&')));
  assert.match(calls(server).at(-1), /^pm2 restart/);
});

test('an unforeseen failure after the app was stopped never leaves it off: it is started again on its old database', { skip: !haveBash }, async () => {
  await seedAtlas();
  const server = makeServer('surprise');
  // a stand-in for the copy tool that blows up in a way the script does not handle specially
  const scripts = path.join(server.root, 'scripts');
  fs.mkdirSync(scripts);
  fs.copyFileSync(path.join(repo, 'scripts/backup-db.mjs'), path.join(scripts, 'backup-db.mjs'));
  fs.writeFileSync(path.join(scripts, 'migrate-mongo.mjs'), 'process.kill(process.pid, "SIGKILL");\n');
  const original = fs.readFileSync(server.envFile, 'utf8');
  const r = (await run(server, ['cutover', '--yes'], { extra: { MIGRATE_SCRIPTS_DIR: posix(scripts) } }));
  assert.notEqual(r.status, 0);
  assert.equal(fs.readFileSync(server.envFile, 'utf8'), original, 'the connection line is unchanged');
  assert.match(calls(server).at(-1), /^pm2 restart/, 'the app was started again');
});

test('rollback puts the saved Atlas line back; status says where the data lives; a second cutover is refused', { skip: !haveBash }, async () => {
  await seedAtlas();
  const server = makeServer('rollback');
  assert.equal((await run(server, ['cutover', '--yes'])).status, 0);
  assert.match((await run(server, ['status'])).stdout, /uses the MongoDB on this server/);
  const again = (await run(server, ['cutover', '--yes']));
  assert.equal(again.status, 1);
  assert.match(again.stdout + again.stderr, /already uses the MongoDB on this server/);

  const cancelled = (await run(server, ['rollback'], { input: 'nope\n' }));
  assert.match(cancelled.stdout, /Cancelled/);
  assert.equal(envLine(server), `MONGODB_URI=${localUri}`);

  const back = (await run(server, ['rollback', '--yes']));
  assert.equal(back.status, 0, back.stdout + back.stderr);
  assert.match(envLine(server), new RegExp(atlasUri.replace(/[.?]/g, '\\$&')));
  assert.match((await run(server, ['status'])).stdout, /uses MongoDB Atlas/);
});

test('prepare starts MongoDB for this server only, with a password and a size limit, and is safe to run twice (Docker replaced by a recorder)', { skip: !haveBash }, async () => {
  const server = makeServer('prepare');
  const log = path.join(server.root, 'docker.log').replace(/\\/g, '/');
  fs.writeFileSync(path.join(server.bin, 'docker'), `#!/usr/bin/env bash
echo "docker $*" >> "${log}"
case "$1" in
  --version) echo "Docker version 27.0.0, build x" ;;
  ps) [ -f "${log}.created" ] && echo "7heaven-mongo" ;;
  run) touch "${log}.created" ;;
  exec) if printf '%s' "$*" | grep -q ping; then echo 1; else echo "app user ready"; fi ;;
esac
exit 0
`, { mode: 0o755 });
  const first = (await run(server, ['prepare'], { extra: { MIGRATE_TEST_TARGET_URI: '' } }));
  assert.equal(first.status, 0, first.stdout + first.stderr);
  assert.match(first.stdout, /the app's database user exists/);
  const creds = fs.readFileSync(path.join(server.root, 'creds'), 'utf8');
  assert.match(creds, /^ROOT_PASSWORD=[0-9a-f]{48}\nAPP_PASSWORD=[0-9a-f]{48}\n$/, 'two long random passwords were made');
  const dockerRun = fs.readFileSync(log, 'utf8').split('\n').find((l) => l.startsWith('docker run'));
  assert.match(dockerRun, /-p 127\.0\.0\.1:27017:27017/, 'reachable from this server only');
  assert.doesNotMatch(dockerRun, /0\.0\.0\.0:|-p 27017/);
  assert.match(dockerRun, /--restart unless-stopped/);
  assert.match(dockerRun, /--auth/);
  assert.match(dockerRun, /--memory 1800m/);
  assert.match(dockerRun, /--wiredTigerCacheSizeGB 1/);
  assert.match(dockerRun, /-v 7heaven-mongo-data:\/data\/db/, 'the data lives in a Docker volume that survives restarts');
  assert.doesNotMatch(first.stdout, new RegExp(creds.match(/ROOT_PASSWORD=(\w+)/)[1]), 'the password is never printed');

  const second = (await run(server, ['prepare'], { extra: { MIGRATE_TEST_TARGET_URI: '' } }));
  assert.equal(second.status, 0, second.stdout + second.stderr);
  assert.equal(fs.readFileSync(path.join(server.root, 'creds'), 'utf8'), creds, 'the passwords are kept, not remade');
  assert.equal(fs.readFileSync(log, 'utf8').split('\n').filter((l) => l.startsWith('docker run')).length, 1, 'the container is not created twice');
});

test('photo-limit raises the photo storage limit in .env, restarts the app, and refuses silly values', { skip: !haveBash }, async () => {
  const server = makeServer('photolimit');
  const before = fs.readFileSync(server.envFile, 'utf8');
  assert.notEqual((await run(server, ['photo-limit'])).status, 0, 'a number is required');
  assert.notEqual((await run(server, ['photo-limit', '100'])).status, 0, 'less than the default is refused');
  assert.notEqual((await run(server, ['photo-limit', '999999'])).status, 0, 'an absurd number is refused');
  assert.equal(fs.readFileSync(server.envFile, 'utf8'), before, 'refusals change nothing');

  const ok = (await run(server, ['photo-limit', '10000']));
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  const env = fs.readFileSync(server.envFile, 'utf8');
  assert.match(env, /^MEDIA_QUOTA_MB=10000$/m);
  assert.match(env, /JWT_SECRET=keep-me\n/);
  assert.match(env, /CHAT_ENCRYPTION_KEY=keep-me-too\n/);
  assert.equal(calls(server).filter((c) => /^pm2 restart/.test(c)).length, 1);

  assert.equal((await run(server, ['photo-limit', '20000'])).status, 0);
  assert.equal((fs.readFileSync(server.envFile, 'utf8').match(/^MEDIA_QUOTA_MB=/gm) || []).length, 1, 'the line is replaced, never duplicated');
  assert.match(fs.readFileSync(server.envFile, 'utf8'), /^MEDIA_QUOTA_MB=20000$/m);
});
