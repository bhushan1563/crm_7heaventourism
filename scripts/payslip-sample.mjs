// Makes a SAMPLE payslip with the real app: node scripts/payslip-sample.mjs [dist] [outputFolder]
//   (build first: cd frontend && npx vite build). Writes sample-payslip.pdf plus screenshots of the page on a laptop and a phone.
// (Based on the browser test harness below; the e2e test itself is scripts/e2e-live.mjs.)
// Real-browser end-to-end test of live chat + notifications + the HR module.
//   Build the app first (cd frontend && npx vite build), then:   node scripts/e2e-live.mjs [full|smoke] [path/to/dist]
// Needs Chrome (set CHROME_PATH if it is not in a standard place). Uses a throwaway in-memory database; nothing real is touched.
// What it does: real backend + real DB, production bundle served by a proxy that (like nginx without the Upgrade headers)
// refuses WebSocket upgrades, and real Chrome browsers driven over the DevTools protocol.
// (original note:) End-to-end: real backend + real DB, production bundle served by a proxy that (like nginx without the Upgrade headers)
// refuses WebSocket upgrades, and real Chrome browsers driven over the DevTools protocol.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const WebSocket = require('ws');

const MODE = 'sample'; // 'smoke' = just "does a live message arrive?", 'full' = everything
const HERE = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.resolve(process.argv[2] || path.join(HERE, '../frontend/dist'));
const CHROME = process.env.CHROME_PATH || [
  'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
].find((p) => fs.existsSync(p));
if (!CHROME) throw new Error('Chrome not found - set CHROME_PATH');
const log = (...a) => console.log(...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (label, fn, ms = 8000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { try { const v = await fn(); if (v) return Date.now() - t0; } catch { /* retry */ } await sleep(80); }
  throw new Error(`TIMEOUT waiting for: ${label}`);
};

const { startDbApp, fakeImage, photoForm, mediaPath } = await import(new URL('../backend/test/integration/helpers-db.js', import.meta.url).href);
const app = await startDbApp();
const { initIO, getIO } = await import(new URL('../backend/src/realtime/io.js', import.meta.url).href);
initIO(app.server);
const target = new URL(app.base);

// ---- the "nginx": serves the production bundle, proxies /api /media /socket.io, drops Upgrade/Connection headers
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.json': 'application/json' };
const proxy = http.createServer((req, res) => {
  if (/^\/(api|media|socket\.io)/.test(req.url)) {
    const headers = { ...req.headers }; delete headers.upgrade; delete headers.connection;
    const up = http.request({ host: target.hostname, port: target.port, path: req.url, method: req.method, headers }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
    up.on('error', () => res.destroy()); req.pipe(up); return;
  }
  let file = path.join(DIST, decodeURIComponent(req.url.split('?')[0]));
  if (!file.startsWith(DIST) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, 'index.html');
  res.writeHead(200, { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  fs.createReadStream(file).pipe(res);
});
proxy.on('upgrade', (req, socket) => socket.destroy());
await new Promise((r) => proxy.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${proxy.address().port}`;

// ---- people + a conversation
const mk = (role, firstName) => app.makeUser(role, { hrStatus: 'verified', firstName, lastName: 'Tester' });
const A = await mk('Sales', 'Asha');
const B = await mk('Ops', 'Bhavna');
const C = await mk('Sales', 'Chetan');
const api = (p, o) => app.call(`/api/hr/chat${p}`, o);
const thread = (await api('/threads', { method: 'POST', token: A.token, json: { participantIds: [String(B.user._id)] } })).body.data;
const TID = String(thread._id);

// ---- Chrome via CDP
let nextPort = 9400;
const browsers = [];
// Every browser gets its own temporary profile (hundreds of MB once it has run); remove them all when the script ends, however it ends.
const profileDirs = [];
process.on('exit', () => { for (const d of profileDirs) { try { fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* still in use: the OS temp cleaner gets it */ } } });
async function launch(width, height) {
  const port = nextPort++;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'e2e-chrome-'));
  profileDirs.push(dir);
  const proc = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', `--remote-debugging-port=${port}`, '--remote-allow-origins=*', `--user-data-dir=${dir}`, `--window-size=${width},${height}`, 'about:blank'], { stdio: 'ignore' });
  browsers.push(proc);
  await until('chrome up', async () => (await fetch(`http://127.0.0.1:${port}/json/version`)).ok, 15000);
  return { port, proc };
}
async function openPage(port, url = 'about:blank') {
  const t = await (await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' })).json();
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r) => ws.on('open', r));
  let id = 0; const pending = new Map(); const consoleMsgs = [];
  ws.on('message', (m) => {
    const d = JSON.parse(m);
    if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); }
    if (d.method === 'Runtime.consoleAPICalled') consoleMsgs.push(`${d.params.type}: ${d.params.args.map((a) => a.value ?? a.description).join(' ')}`);
  });
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  await send('Runtime.enable'); await send('Page.enable'); await send('Network.enable');
  const page = {
    consoleMsgs,
    send,
    async eval(expr) { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.text + ' ' + (r.result.exceptionDetails.exception?.description || '')); return r.result?.result?.value; },
    async goto(u) { await send('Page.navigate', { url: u }); await sleep(300); await until('page ready', async () => (await page.eval('document.readyState')) === 'complete', 15000); },
    async login(user, u) {
      await page.goto(`${BASE}/login`);
      await page.eval(`localStorage.setItem('7heaven_token', ${JSON.stringify(user.token)}); localStorage.setItem('7heaven_user', ${JSON.stringify(JSON.stringify({ _id: String(user.user._id), firstName: user.user.firstName, lastName: user.user.lastName, email: user.user.email, role: user.user.role, hrStatus: 'verified' }))}); true`);
      await page.goto(u);
    },
    text: () => page.eval('document.body.innerText'),
    async type(selector, value) { await page.eval(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); el.focus(); return true; })()`); await send('Input.insertText', { text: value }); },
    click: (js) => page.eval(js),
    offline: (off) => send('Network.emulateNetworkConditions', { offline: off, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }),
    close: () => { try { ws.close(); } catch { /* */ } }
  };
  return page;
}


const OUT = path.resolve(process.argv[3] || path.join(HERE, '../docs'));
fs.mkdirSync(OUT, { recursive: true });
const { default: DepartmentModel } = await import(new URL('../backend/src/models/Department.js', import.meta.url).href);
const { default: UserModel } = await import(new URL('../backend/src/models/User.js', import.meta.url).href);
const { createOrUpdatePayslip } = await import(new URL('../backend/src/controllers/payrollController.js', import.meta.url).href);
const dept = await DepartmentModel.create({ name: 'Operations', code: 'OPS' });
await UserModel.updateOne({ _id: A.user._id }, { firstName: 'Asha', lastName: 'Rao', employeeId: 'EMP-4F2A91', department: dept._id, email: 'asha.rao@example.com' });
const now = new Date();
const CUSTOM = process.env.PAYSLIP_LINES === 'many';
await createOrUpdatePayslip(CUSTOM ? {
  userId: A.user._id, month: now.getMonth() + 1, year: now.getFullYear(),
  lines: [
    ...['Basic Salary:28000', 'House Rent Allowance:11200', 'Conveyance Allowance:1600', 'Medical Allowance:1250', 'Special Allowance:3300', 'Overtime:2400', 'Festival Bonus:5000', 'Performance Incentive:4500', 'Travel Reimbursement:1800', 'Internet Allowance:600', 'Mobile Allowance:500', 'Shift Allowance:900'].map((x) => ({ key: `e_${x.split(':')[0]}`, label: x.split(':')[0], kind: 'earning', amount: Number(x.split(':')[1]) })),
    ...['Provident Fund:3360', 'Professional Tax:200', 'Income Tax (TDS):1500', 'Loan Recovery:2000', 'Advance Recovery:1000', 'Canteen:450', 'Late Marks:300', 'Insurance:700'].map((x) => ({ key: `d_${x.split(':')[0]}`, label: x.split(':')[0], kind: 'deduction', amount: Number(x.split(':')[1]) })),
    ...['PF (employer):3360', 'Gratuity:1500'].map((x) => ({ key: `r_${x.split(':')[0]}`, label: x.split(':')[0], kind: 'employer', amount: Number(x.split(':')[1]) }))
  ],
  actor: { id: '', name: 'Meera Admin' }
} : {
  userId: A.user._id, month: now.getMonth() + 1, year: now.getFullYear(),
  earnings: { basicDA: 28000, hra: 11200, cca: 2500, otherAllowances: 3300 },
  contributions: { pfEmployee: 3360, pfEmployer: 3360, esi: 0 },
  deductions: { professionalTax: 200, incomeTax: 1500, otherDeductions: 0 },
  actor: { id: '', name: 'Meera Admin' }
});
try {
  for (const [label, w, h] of [['laptop', 1200, 1000], ['phone', 390, 800]]) {
    const b = await launch(w, h);
    const page = await openPage(b.port);
    await page.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: label === 'phone' ? 2 : 1, mobile: label === 'phone' });
    await page.login(A, `${BASE}/hr/payroll`);
    await until('payslip page', async () => (await page.text()).includes('PAYSLIP'), 20000);
    await sleep(1500);
    await page.eval(`document.querySelector('.ps-viewer').scrollIntoView(); true`);
    await sleep(500);
    const shot = await page.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(OUT, `sample-payslip-${label}.png`), Buffer.from(shot.result.data, 'base64'));
    log(`saved sample-payslip-${label}.png`);
    if (label === 'laptop') {
      const dl = fs.mkdtempSync(path.join(os.tmpdir(), 'dl-'));
      await page.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: dl });
      await page.eval(`[...document.querySelectorAll('button')].find((x) => /Download PDF/.test(x.innerText)).click(); true`);
      await until('pdf downloaded', async () => fs.readdirSync(dl).some((f) => f.endsWith('.pdf')), 30000);
      const file = fs.readdirSync(dl).find((f) => f.endsWith('.pdf'));
      fs.copyFileSync(path.join(dl, file), path.join(OUT, 'sample-payslip.pdf'));
      log(`saved sample-payslip.pdf (${fs.statSync(path.join(OUT, 'sample-payslip.pdf')).size} bytes)`);
    }
  }
} catch (e) { log('FAILED:', e.message); }
browsers.forEach((b) => b.kill());
await sleep(400);
process.exit(0);
