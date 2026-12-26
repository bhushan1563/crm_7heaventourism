// Proves that a database backup is COMPLETE and READABLE, without needing any database:
//
//   node scripts/check-backup.mjs <backup folder>            one backup (a folder that contains manifest.json)
//   node scripts/check-backup.mjs <folder with many backups>  every backup folder inside it
//
// For each collection it unzips the file, reads every document, and checks that the number of documents equals what the backup's
// manifest says was saved, that every line is valid and has an _id, and that the file is not cut short. Exit code 0 only if all is well.
// (Made for the copies you keep on your own computer: run it after downloading, so you know the copy is good before you need it.)
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { createGunzip } from 'node:zlib';
import { BSON } from 'mongodb';

const target = process.argv[2];
if (!target) {
  console.error('Usage: node scripts/check-backup.mjs <backup folder>');
  process.exit(2);
}
const root = path.resolve(target);
if (!fs.existsSync(root)) {
  console.error(`Not found: ${root}`);
  process.exit(2);
}

const isBackup = (dir) => fs.existsSync(path.join(dir, 'manifest.json'));
const folders = isBackup(root)
  ? [root]
  : fs.readdirSync(root, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => path.join(root, e.name)).filter(isBackup).sort();
if (!folders.length) {
  console.error(`No backup found in ${root} (a backup is a folder that contains manifest.json).`);
  process.exit(2);
}

const checkCollection = async (dir, name, expected) => {
  const file = path.join(dir, `${name}.jsonl.gz`);
  if (!fs.existsSync(file)) return { problem: `${name}: the file ${name}.jsonl.gz is missing` };
  let docs = 0;
  try {
    const lines = readline.createInterface({ input: fs.createReadStream(file).pipe(createGunzip()), crlfDelay: Infinity });
    for await (const line of lines) {
      if (!line.trim()) continue;
      const doc = BSON.EJSON.parse(line, { relaxed: false });
      if (doc._id === undefined) return { problem: `${name}: document ${docs + 1} has no _id` };
      docs++;
    }
  } catch (error) {
    return { problem: `${name}: the file is damaged or cut short after ${docs} documents (${error.message})` };
  }
  if (docs !== expected) return { problem: `${name}: ${docs} documents in the file but the backup says ${expected} were saved` };
  return { docs };
};

let bad = 0;
for (const dir of folders) {
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  console.log(`\n${path.basename(dir)}  (database "${manifest.database}", saved ${manifest.createdAt})`);
  const problems = [];
  let total = 0;
  for (const [name, expected] of Object.entries(manifest.collections)) {
    const r = await checkCollection(dir, name, expected);
    if (r.problem) { problems.push(r.problem); console.log(`  PROBLEM  ${r.problem}`); } else { total += r.docs; console.log(`  ok       ${name.padEnd(24)} ${String(r.docs).padStart(8)} documents`); }
  }
  if (problems.length) { bad++; console.log(`  => NOT GOOD: ${problems.length} problem(s)`); } else console.log(`  => GOOD: ${total} documents in ${Object.keys(manifest.collections).length} collections, all readable and complete`);
}
console.log(bad ? `\n${bad} of ${folders.length} backup(s) have problems.` : `\nAll ${folders.length} backup(s) are complete and readable.`);
process.exit(bad ? 1 : 0);
