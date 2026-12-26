// Moves the whole database from one MongoDB to another (for example Atlas -> the MongoDB on your own server) and proves the move is exact.
//
//   SOURCE_MONGODB_URI='mongodb+srv://...' TARGET_MONGODB_URI='mongodb://...' node scripts/migrate-mongo.mjs [options]
//
//   (no option)    copy everything, then verify
//   --inspect      only look: list what the SOURCE holds (collections, documents, size). Needs only SOURCE_MONGODB_URI.
//   --verify-only  do not copy, only prove that target == source (safe to run any time)
//   --live         the SOURCE is in use while copying (a practice run): documents that changed meanwhile are reported but are not a
//                  failure. Missing collections or indexes still are. Never used for the real move.
//   --drop         the target already holds data (a rehearsal, an earlier try): replace it. Only the TARGET is ever changed.
//
// The addresses are read from the environment (never from the command line) so passwords do not show up in the process list, and they
// are never printed. The SOURCE is only read - this script contains no write, update or delete on it.
// Exit code 0 only when every collection, document and index matches byte for byte.
import dns from 'node:dns';
import { MongoClient } from 'mongodb';
import { assertDifferentDatabases, copyDatabase, hidePassword, inspectDatabase, verifyDatabases } from './lib/mongoCopy.mjs';

const args = process.argv.slice(2);
const inspectOnly = args.includes('--inspect');
const verifyOnly = args.includes('--verify-only');
const drop = args.includes('--drop');
const live = args.includes('--live');
const unknown = args.filter((a) => !['--verify-only', '--drop', '--inspect', '--live'].includes(a));
if (unknown.length) {
  console.error(`Unknown option(s): ${unknown.join(' ')}\nOptions: --inspect  --verify-only  --drop  --live`);
  process.exit(2);
}

const from = process.env.SOURCE_MONGODB_URI;
const to = process.env.TARGET_MONGODB_URI;
if (!from || (!to && !inspectOnly)) {
  console.error('Set SOURCE_MONGODB_URI (the database to copy FROM) and TARGET_MONGODB_URI (the one to copy TO) in the environment.');
  process.exit(2);
}

dns.setDefaultResultOrder('ipv4first');
const dnsServers = (process.env.DNS_SERVERS || '').split(',').map((s) => s.trim()).filter(Boolean);
if (dnsServers.length) dns.setServers(dnsServers);

const say = (line = '') => console.log(line);
const clients = [];
const open = async (uri) => {
  const wait = Number(process.env.MIGRATE_CONNECT_TIMEOUT_MS) || 20000;
  // No single database operation here (one batch of documents, one index build, one checksum batch) takes minutes: if one does, something
  // is wrong, and a clear error beats waiting for ever. (Big copies are made of many small operations, so this does not limit their size.)
  const socketWait = Number(process.env.MIGRATE_SOCKET_TIMEOUT_MS) || 15 * 60 * 1000;
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: wait, connectTimeoutMS: wait, socketTimeoutMS: socketWait, maxPoolSize: 4, appName: '7heaven-migrate' });
  clients.push(client);
  await client.connect();
  return client;
};

try {
  const source = await open(from);
  if (inspectOnly) {
    const info = await inspectDatabase(source.db());
    const rows = Object.entries(info);
    say(`Database "${source.db().databaseName}":`);
    for (const [name, s] of rows) say(s.view ? `  ${name.padEnd(24)} view` : `  ${name.padEnd(24)} ${String(s.docs).padStart(8)} documents  ${(s.bytes / 1048576).toFixed(1).padStart(8)} MB  ${s.indexes} indexes`);
    const total = rows.reduce((n, [, s]) => n + (s.bytes || 0), 0);
    say(`TOTAL ${rows.length} collections, ${rows.reduce((n, [, s]) => n + (s.docs || 0), 0)} documents, ${(total / 1048576).toFixed(1)} MB of data`);
    process.exit(0);
  }
  const target = await open(to);
  const src = source.db();
  const dst = target.db();
  assertDifferentDatabases(from, to, src.databaseName, dst.databaseName);

  say(`From:  database "${src.databaseName}"  (${hidePassword(from).replace(/\?.*$/, '')})`);
  say(`To:    database "${dst.databaseName}"  (${hidePassword(to).replace(/\?.*$/, '')})`);
  const started = Date.now();

  if (!verifyOnly) {
    say(`\nCopying${drop ? ' (replacing what the target holds)' : ''} ...`);
    const summary = await copyDatabase(src, dst, { drop, log: say });
    const docs = Object.values(summary).reduce((n, s) => n + (s.docs || 0), 0);
    say(`Copied ${docs} documents in ${Object.keys(summary).length} collections (${((Date.now() - started) / 1000).toFixed(0)}s).`);
  }

  say('\nVerifying that the copy is identical (counts, indexes and a checksum of every stored document) ...');
  const result = await verifyDatabases(src, dst, { log: say });
  if (!result.ok && live && result.driftOnly) {
    say('\nSMALL DIFFERENCES (expected in a practice run: people were using the app while it was copied):');
    for (const p of result.problems) say(`  - ${p}`);
    say('Everything else - all collections, indexes and the bulk of the documents - copied correctly. The real move stops the app first, so it has to be, and will be proven, exact.');
  } else if (!result.ok) {
    say('\nNOT IDENTICAL:');
    for (const p of result.problems) say(`  - ${p}`);
    process.exitCode = 1;
  } else {
    const docs = Object.values(result.collections).reduce((n, s) => n + (s.docs || 0), 0);
    say(`\nIDENTICAL: all ${docs} documents in ${Object.keys(result.collections).length} collections, with all indexes, match byte for byte.`);
  }
} catch (error) {
  console.error(`\nFailed: ${hidePassword(error.message)}`);
  process.exitCode = 1;
} finally {
  await Promise.all(clients.map((c) => c.close().catch(() => {})));
}
