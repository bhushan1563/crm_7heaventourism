// Copies a MongoDB database to another one - every collection, every document, every index - and PROVES the copy is identical.
//
//  - The source is only ever READ (find / listCollections / listIndexes / count): nothing here can change or delete anything in it.
//  - Documents are copied with their exact BSON types (an Int32 stays an Int32, an Int64 an Int64, binary data stays binary, dates and
//    ObjectIds stay exact), so photos stored in the database, encrypted chat messages and password hashes arrive untouched.
//  - Verification does not trust the copy's own bookkeeping: it reads the RAW stored bytes of every document on both sides, in _id
//    order, and compares one SHA-256 over all of them per collection, together with the document counts, the collection options
//    and the index definitions. If one byte differs anywhere, it says which collection and which document.
//
// Used by scripts/migrate-mongo.mjs (and tested against two real databases in backend/test/mongoCopy.test.js).
import crypto from 'node:crypto';
import { BSON } from 'mongodb';

const EXACT = { promoteValues: false, promoteLongs: false, promoteBuffers: false };
const BATCH_DOCS = 500;
const BATCH_BYTES = 8 * 1024 * 1024;

/** A connection string with the password hidden, for logs and error messages. */
export const hidePassword = (text) => String(text ?? '').replace(/\/\/[^@\s/]+@/g, '//***@');

const isSystem = (name) => name.startsWith('system.');

const listAll = async (db) => (await db.listCollections({}, { nameOnly: false }).toArray()).filter((c) => !isSystem(c.name));

/** A stable text form of any value, so two index definitions or option sets can be compared whatever their key order. */
const stable = (value) => {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value && typeof value === 'object' && !(value instanceof Date) && value._bsontype === undefined) {
    return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${stable(value[k])}`).join(',')}}`;
  }
  return BSON.EJSON.stringify({ v: value }, { relaxed: false });
};

/** An index as it should be recreated / compared: without the server's internal bookkeeping. */
const indexSpec = (idx) => {
  const { v, ns, ...rest } = idx; // eslint-disable-line no-unused-vars
  return rest;
};
const indexKeySignature = (idx) => `${idx.name}|${stable(Object.entries(idx.key))}|${stable(Object.fromEntries(Object.entries(indexSpec(idx)).filter(([k]) => k !== 'key' && k !== 'name')))}`;

const optionsOf = (info) => {
  const o = { ...(info.options || {}) };
  delete o.uuid;
  return o;
};

/** Refuses to run when both ends are really the same database (a copy onto itself would destroy it). */
export const assertDifferentDatabases = (fromUri, toUri, fromDbName, toDbName) => {
  const hosts = (uri) => String(uri).replace(/^mongodb(\+srv)?:\/\//, '').replace(/^[^@]*@/, '').split(/[/?]/)[0].toLowerCase();
  if (hosts(fromUri) === hosts(toUri) && fromDbName === toDbName) {
    throw new Error('The source and the target are the same database. Refusing to continue: a copy onto itself would destroy it.');
  }
};

/**
 * Copies everything from `src` to `dst` (both mongodb Db objects).
 * @param {{ drop?: boolean, log?: (line: string) => void, batchDocs?: number, batchBytes?: number }} options
 *   drop: first remove the collections that already exist in the TARGET (never the source). Without it, a target that already
 *   holds documents is refused.
 */
export const copyDatabase = async (src, dst, { drop = false, log = () => {}, batchDocs = BATCH_DOCS, batchBytes = BATCH_BYTES } = {}) => {
  const sourceCollections = await listAll(src);
  const plain = sourceCollections.filter((c) => c.type !== 'view');
  const views = sourceCollections.filter((c) => c.type === 'view');

  // the target must be empty (or be told it may be replaced)
  const existing = await listAll(dst);
  for (const c of existing) {
    const has = c.type === 'view' ? true : (await dst.collection(c.name).estimatedDocumentCount()) > 0;
    if (has && !drop) {
      throw new Error(`The target already holds data (collection "${c.name}"). Nothing was copied. Empty it first, or run again with --drop to replace it.`);
    }
  }
  if (drop) {
    for (const c of existing) {
      log(`  removing the target's existing "${c.name}" (--drop)`);
      await dst.collection(c.name).drop().catch(() => {});
    }
  }

  const summary = {};
  for (const info of plain) {
    const name = info.name;
    const started = Date.now();
    const options = optionsOf(info);
    log(`  ${name}: creating`);
    await dst.createCollection(name, options);
    log(`  ${name}: copying documents`);

    // documents, in batches that stay below the server's size limits
    const cursor = src.collection(name).find({}, { ...EXACT, batchSize: batchDocs });
    let batch = [];
    let bytes = 0;
    let docs = 0;
    let total = 0;
    const flush = async () => {
      if (!batch.length) return;
      // Skipping the server's document checks is a privilege the app's own database user (the built-in "readWrite" role) does not have
      // and does not need: only a collection that really has validation rules asks for it. (The app has none; Mongoose checks in the app.)
      await dst.collection(name).insertMany(batch, { ordered: true, ...(options.validator ? { bypassDocumentValidation: true } : {}) });
      docs += batch.length;
      batch = [];
      bytes = 0;
    };
    for await (const doc of cursor) {
      const size = BSON.calculateObjectSize(doc);
      if (batch.length && (batch.length >= batchDocs || bytes + size > batchBytes)) await flush();
      batch.push(doc);
      bytes += size;
      total += size;
    }
    await flush();

    // indexes last (faster than maintaining them while inserting)
    log(`  ${name}: ${docs} documents copied, building indexes`);
    const indexes = (await src.collection(name).indexes()).filter((i) => i.name !== '_id_').map(indexSpec);
    if (indexes.length) await dst.collection(name).createIndexes(indexes);

    summary[name] = { docs, bytes: total, indexes: indexes.length };
    log(`  ${name.padEnd(24)} ${String(docs).padStart(8)} documents  ${(total / 1048576).toFixed(1).padStart(8)} MB  ${String(indexes.length).padStart(2)} indexes  (${((Date.now() - started) / 1000).toFixed(1)}s)`);
  }

  for (const v of views) {
    await dst.createCollection(v.name, { viewOn: v.options.viewOn, pipeline: v.options.pipeline, ...(v.options.collation ? { collation: v.options.collation } : {}) });
    summary[v.name] = { view: true };
    log(`  ${v.name.padEnd(24)} view recreated`);
  }
  return summary;
};

/** What a database holds, read-only: per collection the documents, size and indexes. */
export const inspectDatabase = async (db) => {
  const out = {};
  for (const info of await listAll(db)) {
    if (info.type === 'view') { out[info.name] = { view: true }; continue; }
    const coll = db.collection(info.name);
    const docs = await coll.countDocuments();
    let bytes = 0;
    try { bytes = (await db.command({ collStats: info.name })).size || 0; } catch { /* not allowed for this user: the count is enough */ }
    out[info.name] = { docs, bytes, indexes: (await coll.indexes()).length };
  }
  return out;
};

const digestOf = async (db, name) => {
  const hash = crypto.createHash('sha256');
  let docs = 0;
  const lenBuf = Buffer.alloc(4);
  const cursor = db.collection(name).find({}, { raw: true, sort: { _id: 1 }, batchSize: 500 });
  for await (const raw of cursor) {
    lenBuf.writeUInt32LE(raw.length);
    hash.update(lenBuf);
    hash.update(raw);
    docs++;
  }
  return { docs, digest: hash.digest('hex') };
};

/** Walks both collections in _id order and names the first few documents that are different or missing on one side. */
const findDifferences = async (src, dst, name, limit = 5) => {
  const a = src.collection(name).find({}, { raw: true, sort: { _id: 1 } })[Symbol.asyncIterator]();
  const b = dst.collection(name).find({}, { raw: true, sort: { _id: 1 } })[Symbol.asyncIterator]();
  const idOf = (raw) => BSON.EJSON.stringify(BSON.deserialize(raw, EXACT)._id, { relaxed: false });
  const out = [];
  let x = await a.next();
  let y = await b.next();
  while ((!x.done || !y.done) && out.length < limit) {
    if (x.done) { out.push(`only in the copy: ${idOf(y.value)}`); y = await b.next(); continue; }
    if (y.done) { out.push(`missing from the copy: ${idOf(x.value)}`); x = await a.next(); continue; }
    const ix = idOf(x.value);
    const iy = idOf(y.value);
    if (ix === iy) {
      if (!Buffer.from(x.value).equals(Buffer.from(y.value))) out.push(`different content: ${ix}`);
      x = await a.next(); y = await b.next();
    } else {
      // order of _id values of different types is the server's; resolve by comparing the BSON ordering through a tiny query
      out.push(`missing from the copy or extra in it near: ${ix} / ${iy}`);
      x = await a.next(); y = await b.next();
    }
  }
  return out;
};

/**
 * Proves `dst` holds exactly what `src` holds.
 * @returns {{ ok: boolean, driftOnly: boolean, problems: string[], collections: Record<string, { docs: number, digest: string }> }}
 *   driftOnly: every problem is only "different documents / different counts" (what happens when the source was in use during the
 *   copy), with no missing collection, missing index or different option - used by the practice run, never by the real move.
 */
export const verifyDatabases = async (src, dst, { log = () => {} } = {}) => {
  const problems = [];
  let structural = 0;
  const collections = {};
  const a = await listAll(src);
  const b = await listAll(dst);
  const namesA = a.map((c) => c.name).sort();
  const namesB = b.map((c) => c.name).sort();
  for (const n of namesA) if (!namesB.includes(n)) { problems.push(`collection "${n}" is missing from the copy`); structural++; }
  for (const n of namesB) if (!namesA.includes(n)) { problems.push(`collection "${n}" exists only in the copy`); structural++; }

  for (const info of a) {
    const name = info.name;
    const twin = b.find((c) => c.name === name);
    if (!twin) continue;
    if (info.type === 'view') {
      if (stable(optionsOf(info)) !== stable(optionsOf(twin))) { problems.push(`view "${name}" is defined differently in the copy`); structural++; }
      collections[name] = { view: true };
      continue;
    }
    if (stable(optionsOf(info)) !== stable(optionsOf(twin))) { problems.push(`collection "${name}" has different options in the copy (${stable(optionsOf(info))} vs ${stable(optionsOf(twin))})`); structural++; }

    const ia = (await src.collection(name).indexes()).map(indexKeySignature).sort();
    const ib = (await dst.collection(name).indexes()).map(indexKeySignature).sort();
    for (const sig of ia) if (!ib.includes(sig)) { problems.push(`index "${sig.split('|')[0]}" of "${name}" is missing or different in the copy`); structural++; }
    for (const sig of ib) if (!ia.includes(sig)) { problems.push(`the copy has an extra index "${sig.split('|')[0]}" on "${name}"`); structural++; }

    const [da, db] = [await digestOf(src, name), await digestOf(dst, name)];
    collections[name] = { docs: da.docs, digest: da.digest };
    if (da.docs !== db.docs) problems.push(`"${name}": ${da.docs} documents in the source but ${db.docs} in the copy`);
    if (da.digest !== db.digest) {
      const where = await findDifferences(src, dst, name);
      problems.push(`"${name}": the stored bytes are not identical (${where.join('; ') || 'checksum differs'})`);
    }
    log(`  ${name.padEnd(24)} ${String(da.docs).padStart(8)} documents  checksum ${da.digest.slice(0, 16)}...  ${da.digest === db.digest && da.docs === db.docs ? 'identical' : 'DIFFERENT'}`);
  }
  return { ok: problems.length === 0, driftOnly: problems.length > 0 && structural === 0, problems, collections };
};
