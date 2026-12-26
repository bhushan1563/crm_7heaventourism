import { decryptText } from './chatCrypto.js';

// "Download all app data": every collection of the database turned into plain rows (one table per collection) that the
// settings screen puts into an Excel workbook (one sheet each) or one CSV file. Built from the stored documents themselves, so a
// collection added to the app later is exported without touching this file.
//
// What is deliberately NOT in the rows, and why (the screen tells the Admin the same):
// - the photo bytes (the `media` collection keeps their details, not the pictures - they are hundreds of MB; the database backup has them);
// - the SMTP password and the devices' push keys: secrets that are only useful to someone attacking the app;
// - passwords as the person typed them: nobody can recover those, the app only stores a scrambled form (a hash).

export const MAX_ROWS_PER_COLLECTION = 100000;
export const MAX_CELL_CHARS = 32000; // Excel refuses a cell longer than 32,767 characters

// Parts of a document that are never exported, by "collection.dotted.path".
const LEFT_OUT = new Set(['users.pushSubscriptions', 'hrsettings.smtp.pass', 'media.data', 'media.thumb']);
// Never read from the database at all (their bytes are the 99% of its size).
const NOT_READ = { media: { data: 0, thumb: 0 } };
const SKIPPED_COLLECTIONS = /^system\./;

const isPlainObject = (v) => v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype;
const typeOf = (v) => (v && typeof v === 'object' ? v._bsontype : undefined);

/** One stored value as a spreadsheet cell: a string, number or boolean (or undefined for "nothing"). */
const cell = (value) => {
  if (value === null || value === undefined) return undefined;
  if (typeof value === 'number') return Number.isFinite(value) ? value : String(value);
  if (typeof value === 'boolean') return value;
  if (typeof value === 'bigint') return String(value);
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? '' : value.toISOString();
  if (typeof value === 'string') {
    if (value.startsWith('data:') && value.length > 200) return '[embedded picture - not exported]';
    return value.length > MAX_CELL_CHARS ? `${value.slice(0, MAX_CELL_CHARS - 40)} ...[cut: too long for one cell]` : value;
  }
  const bson = typeOf(value);
  if (bson === 'ObjectId' || bson === 'ObjectID') return String(value);
  if (bson === 'Binary') return `[binary ${value.length()} bytes]`;
  if (bson === 'Decimal128' || bson === 'Long' || bson === 'Int32' || bson === 'Double') return value.toString();
  if (Buffer.isBuffer(value)) return `[binary ${value.length} bytes]`;
  return undefined;
};

/** The same value as plain JSON-able data (for arrays of objects, which do not fit in one cell otherwise). */
const plain = (value, path, left) => {
  const c = cell(value);
  if (c !== undefined || value === null || value === undefined) return c === undefined ? null : c;
  if (Array.isArray(value)) return value.map((v) => plain(v, path, left));
  if (isPlainObject(value)) {
    const out = {};
    for (const [k, v] of Object.entries(value)) if (!left.has(`${path}.${k}`)) out[k] = plain(v, `${path}.${k}`, left);
    return out;
  }
  return String(value);
};

const clip = (text) => (text.length > MAX_CELL_CHARS ? `${text.slice(0, MAX_CELL_CHARS - 40)} ...[cut: too long for one cell]` : text);

/** Flattens one document: nested objects become "address.city" columns, lists of plain things become "a, b, c", other lists JSON. */
export const flattenDocument = (doc, collection, left = LEFT_OUT) => {
  const row = {};
  const walk = (value, key, path) => {
    if (left.has(path)) return;
    const c = cell(value);
    if (c !== undefined) { row[key] = c; return; }
    if (value === null || value === undefined) return;
    if (Array.isArray(value)) {
      if (!value.length) return;
      const simple = value.every((v) => v === null || ['string', 'number', 'boolean'].includes(typeof v) || ['ObjectId', 'ObjectID'].includes(typeOf(v)) || v instanceof Date);
      row[key] = simple ? clip(value.map((v) => String(cell(v) ?? '')).join(', ')) : clip(JSON.stringify(plain(value, path, left)));
      return;
    }
    if (isPlainObject(value)) {
      for (const [k, v] of Object.entries(value)) walk(v, key ? `${key}.${k}` : k, `${path}.${k}`);
      return;
    }
    row[key] = String(value);
  };
  for (const [k, v] of Object.entries(doc)) walk(v, k, `${collection}.${k}`);
  return row;
};

/** Tidies one collection's rows (a chat message gets its readable text) before they are flattened. */
const prepare = (collection, doc) => {
  if (collection === 'chatmessages' && typeof doc.ciphertext === 'string') {
    const { ciphertext, iv, authTag, ...rest } = doc;
    return { ...rest, text: ciphertext ? decryptText({ ciphertext, iv, authTag }) : '' };
  }
  return doc;
};

/** Column list: _id first, then every other key in the order it was first seen. */
export const columnsOf = (rows) => {
  const seen = new Set(['_id']);
  const columns = ['_id'];
  for (const row of rows) for (const key of Object.keys(row)) if (!seen.has(key)) { seen.add(key); columns.push(key); }
  return columns.filter((c) => c !== '_id' || rows.some((r) => '_id' in r));
};

/**
 * Reads every collection of `db` (a MongoDB driver Db). Returns { collections: [{ name, columns, rows, count, truncated }] }.
 * Photo bytes are never read from the database (a projection leaves them out), so this stays fast and small.
 */
export const exportAllCollections = async (db) => {
  const infos = (await db.listCollections({}, { nameOnly: true }).toArray())
    .map((c) => c.name)
    .filter((name) => !SKIPPED_COLLECTIONS.test(name))
    .sort((a, b) => a.localeCompare(b));
  const collections = [];
  for (const name of infos) {
    const collection = db.collection(name);
    const count = await collection.countDocuments({});
    const cursor = collection.find({}, { projection: NOT_READ[name] }).sort({ _id: 1 }).limit(MAX_ROWS_PER_COLLECTION);
    const rows = [];
    for await (const doc of cursor) rows.push(flattenDocument(prepare(name, doc), name));
    collections.push({ name, columns: columnsOf(rows), rows, count, truncated: count > rows.length });
  }
  return { collections };
};
