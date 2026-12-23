// Runs every sample card in backend/test/fixtures/cards through the real scanner (OCR + parsing) and prints what it found.
// Usage: node scripts/scanner-eval.mjs [card-name]        (add --raw to also print the OCR text)
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.join(here, '../backend/test/fixtures/cards');
const { processScan } = await import(new URL('../backend/src/controllers/scannerController.js', import.meta.url).href);
const only = process.argv.slice(2).find((a) => !a.startsWith('--'));
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.png') && (!only || x.startsWith(only)))) {
  const buf = fs.readFileSync(path.join(dir, f));
  let out;
  const res = { json: (b) => { out = b; return res; }, status: () => res };
  const t0 = Date.now();
  await processScan({ body: { image: `data:image/png;base64,${buf.toString('base64')}`, scanType: 'eval' } }, res);
  console.log(`\n===== ${f}  (${Date.now() - t0} ms)`);
  if (process.argv.includes('--raw')) console.log('--- OCR text ---\n' + (out.data?.rawText || out.message));
  const { rawText, ...rest } = out.data || { message: out.message };
  console.log(JSON.stringify(rest, null, 1));
}
process.exit(0);
