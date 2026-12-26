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

const MODE = process.argv[2] || 'full'; // 'smoke' = just "does a live message arrive?", 'full' = everything
const HERE = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.resolve(process.argv[3] || path.join(HERE, '../frontend/dist'));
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

const results = [];
// A fresh, isolated browser per person (tabs of one Chrome profile share localStorage, so two users must never share one).
async function session(user, url, w = 1200, h = 800) { const b = await launch(w, h); const p = await openPage(b.port); await p.login(user, url); p.kill = () => { p.close(); b.proc.kill(); }; return p; }
const check = (name, ok, extra = '') => { results.push([name, ok]); log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  - ' + extra : ''}`); };
const sockets = () => [...getIO().of('/').sockets.values()];
const transports = () => sockets().map((s) => s.conn.transport.name).join(',');

try {
  const bA = await launch(1200, 800);
  const bB = await launch(390, 800); // B is on a phone-sized screen
  const pa = await openPage(bA.port); const pb = await openPage(bB.port);
  await pa.login(A, `${BASE}/hr/chat/${TID}`);
  await pb.login(B, `${BASE}/hr`);
  await sleep(2500);
  log(`live connections on the server: ${sockets().length} (transport: ${transports() || 'none'})`);
  const connected = sockets().length >= 2;
  check('both browsers have an authenticated live connection', connected, `${sockets().length} of 2`);
  if (!connected) { log('console(A):', pa.consoleMsgs.filter((m) => /Live updates|socket|error/i.test(m)).slice(0, 3).join(' | ')); }

  // --- A sends through the real UI; B (on the HR dashboard, phone width) must see it without a refresh
  await pa.eval('window.__noReload = 1; true'); await pb.eval('window.__noReload = 1; true');
  await pa.type('input[placeholder="Write a message…"]', 'Hello Bhavna, are you free?');
  const t0 = Date.now();
  await pa.click(`document.querySelector('button[aria-label="Send message"]').click(); true`);
  let arrived = false;
  try { await until('popup on B', async () => (await pb.eval(`document.querySelector('.hr-popup') ? document.querySelector('.hr-popup').innerText : ''`)).includes('Hello Bhavna'), 6000); arrived = true; } catch { /* */ }
  check('B receives A\'s message instantly on the HR dashboard (popup, no refresh)', arrived, arrived ? `${Date.now() - t0} ms` : 'no popup within 6s');
  if (MODE === 'smoke') { log('B console:', pb.consoleMsgs.filter((m) => /Live updates/.test(m)).join(' | ') || '(none)'); throw new Error('__done'); }
  const badge = await pb.eval(`document.querySelector('.hr-bell-badge') ? document.querySelector('.hr-bell-badge').innerText : ''`);
  check('B\'s bell shows an unread count', badge === '1', `badge="${badge}"`);

  // --- B taps View: lands in the conversation (phone layout), message there, popup and bell cleared
  await pb.click(`document.querySelector('.hr-popup .btn-primary').click(); true`);
  await until('B in chat', async () => (await pb.eval('location.pathname')) === `/hr/chat/${TID}`);
  await until('message in B chat', async () => (await pb.text()).includes('Hello Bhavna'));
  check('View opens the right conversation, in the phone chat layout', await pb.eval(`!!document.querySelector('.hr-chat-layout.is-chat-open')`));
  await sleep(800);
  check('reading it clears the bell on B', (await pb.eval(`document.querySelector('.hr-bell-badge') ? 'badge' : 'none'`)) === 'none');
  check('A\'s ticks turn read (blue) without a refresh', await until('ticks', async () => (await pa.text()).includes('✓✓'), 6000).then(() => true).catch(() => false));

  // --- typing indicator B -> A
  await pb.type('input[placeholder="Write a message…"]', 'Yes, give me');
  check('A sees "typing…" while B types', await until('typing', async () => (await pa.text()).includes('typing…'), 5000).then(() => true).catch(() => false));

  // --- B replies; A sees it instantly in the open conversation + the sidebar preview + no duplicate
  await pb.click(`document.querySelector('button[aria-label="Send message"]').click(); true`);
  const t1 = Date.now();
  const gotReply = await until('reply on A', async () => (await pa.text()).includes('Yes, give me'), 5000).then(() => true).catch(() => false);
  check('A receives B\'s reply instantly (no refresh)', gotReply, gotReply ? `${Date.now() - t1} ms` : '');
  const previewOf = () => pa.eval(`[...document.querySelectorAll('.hr-chat-thread-preview')].map((e) => e.innerText).join('|')`);
  const previewMs = await until('preview', async () => (await previewOf()).includes('Yes, give me'), 4000).catch(() => -1); // the list refreshes right after the message lands
  check('A\'s conversation list preview updated', previewMs >= 0, `${await previewOf()} (${previewMs} ms after the message)`);
  const dupes = ((await pa.text()).match(/Yes, give me/g) || []).length;
  check('no duplicate message', dupes >= 1 && (await pa.eval(`[...document.querySelectorAll('.hr-chat-bubble-text')].filter((e) => e.innerText.includes('Yes, give me')).length`)) === 1);

  // --- a run of messages from one person lines up (the first has the avatar; the rest keep its space), on a laptop-size screen
  for (const t of ['run one', 'run two', 'run three']) await api(`/threads/${TID}/messages`, { method: 'POST', token: B.token, json: { text: t } });
  await until('run on A', async () => (await pa.text()).includes('run three'), 6000);
  await sleep(600);
  const edges = JSON.parse(await pa.eval(`JSON.stringify([...document.querySelectorAll('.hr-chat-bubble-row:not(.is-mine) .hr-chat-bubble')].slice(-3).map((e) => Math.round(e.getBoundingClientRect().left)))`));
  check('a run of messages from one person lines up on the left (no shifted bubbles)', edges.length === 3 && edges.every((x) => Math.abs(x - edges[0]) <= 1), JSON.stringify(edges));

  // --- while A is reading the conversation, a new message (text, then a photo with no caption) must leave no unread badge behind
  await api(`/threads/${TID}/messages`, { method: 'POST', token: B.token, json: { text: 'badge check' } });
  await until('badge-check text on A', async () => (await pa.text()).includes('badge check'), 6000);
  await sleep(1500);
  const listBadge = async () => pa.eval(`!!document.querySelector('.hr-chat-thread-row .hr-bell-badge')`);
  const bellBadge = async () => pa.eval(`!!document.querySelector('.app-navbar .hr-bell-badge')`);
  check('a message arriving in the conversation A is reading leaves no unread badge (list or bell)', !(await listBadge()) && !(await bellBadge()));
  const photo = (await app.call(mediaPath('hr_chat'), { method: 'POST', token: B.token, form: photoForm({ image: fakeImage.jpeg(800, 600, 1000) }) })).body.data;
  await api(`/threads/${TID}/messages`, { method: 'POST', token: B.token, json: { attachments: [photo] } });
  await until('photo on A', async () => pa.eval(`!!document.querySelector('.hr-chat-attachment img')`), 6000);
  await sleep(1500);
  const photoPreview = await pa.eval(`[...document.querySelectorAll('.hr-chat-thread-preview')].map((e) => e.innerText).join('|')`);
  check('a photo with no caption shows as "Photo" in the list, not "No messages yet"', /Photo/.test(photoPreview) && !/No messages yet/.test(photoPreview), photoPreview);
  check('...and a photo arriving in the open conversation leaves no unread badge either', !(await listBadge()) && !(await bellBadge()));

  // --- a second session of B (another tab) receives live too
  const pb2 = await session(B, `${BASE}/hr/chat/${TID}`); await sleep(2000);
  await api(`/threads/${TID}/messages`, { method: 'POST', token: A.token, json: { text: 'second-device check' } });
  check('a second logged-in session of B also receives it live', await until('B2', async () => (await pb2.text()).includes('second-device check'), 5000).then(() => true).catch(() => false));
  check('...and so does B\'s first session', await until('B1', async () => (await pb.text()).includes('second-device check'), 5000).then(() => true).catch(() => false));
  // B's second session has done its job. While it stays open on this chat it keeps reading new messages, which (by design: read on any device
  // clears the notification everywhere) would remove the dashboard popup this script checks next.
  pb2.kill();

  // --- network loss + recovery: B goes offline, A sends, B comes back, the missed message appears by itself
  await pb.offline(true); await sleep(1500);
  await api(`/threads/${TID}/messages`, { method: 'POST', token: A.token, json: { text: 'sent while B was offline' } });
  await sleep(1500);
  check('while offline B does not have it yet', !(await pb.text()).includes('sent while B was offline'));
  await pb.offline(false);
  const rec = await until('recovered', async () => (await pb.text()).includes('sent while B was offline'), 20000).then((ms) => ms).catch(() => -1);
  check('after reconnecting B recovers the missed message by itself', rec >= 0, rec >= 0 ? `${rec} ms after the network returned` : 'not recovered in 20s');
  check('no page reload happened anywhere', (await pa.eval('window.__noReload')) === 1 && (await pb.eval('window.__noReload')) === 1);

  // --- B on the dashboard again, A sends: in-app popup shows sender
  await pb.goto(`${BASE}/hr`); await sleep(2500);
  await api(`/threads/${TID}/messages`, { method: 'POST', token: A.token, json: { text: 'popup check' } });
  const pop = await until('popup2', async () => (await pb.eval(`document.querySelector('.hr-popup') ? document.querySelector('.hr-popup').innerText : ''`)).includes('popup check'), 6000).then(() => true).catch(() => false);
  check('popup while on the HR dashboard shows the message', pop);
  const popText = await pb.eval(`document.querySelector('.hr-popup') ? document.querySelector('.hr-popup').innerText.replace(/\\n/g, ' / ') : ''`);
  check('popup names the sender', /Asha/.test(popText), popText);

  // ====================== more scenarios ======================
  // --- popup geometry on the phone-sized browser: inside the screen, under the header, readable
  await pb.goto(`${BASE}/hr`); await sleep(2500);
  await api(`/threads/${TID}/messages`, { method: 'POST', token: A.token, json: { text: 'geometry check' } });
  await until('popup3', async () => (await pb.eval(`!!document.querySelector('.hr-popup')`)), 6000);
  await sleep(600); // let the slide-in finish, or the popup is measured a pixel or two above where it settles
  const rect = await pb.eval(`(() => { const r = document.querySelector('.hr-popup').getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, w: window.innerWidth }; })()`);
  check('on a phone the popup fits inside the screen width', rect.l >= 0 && rect.r <= rect.w, JSON.stringify(rect));
  check('...and sits below the header', rect.t >= 56, `top=${rect.t}`);
  const dismissOk = await pb.eval(`(() => { document.querySelector('.hr-popup .hr-popup-close').click(); return true; })()`) && await until('dismissed', async () => !(await pb.eval(`!!document.querySelector('.hr-popup')`)), 3000).then(() => true).catch(() => false);
  check('Dismiss removes the popup without opening the chat', dismissOk && (await pb.eval('location.pathname')) === '/hr');
  await pb.eval('window.__noReload = 1; true');

  // --- phone chat layout: list -> conversation -> back
  await pb.goto(`${BASE}/hr/chat`); await sleep(1500);
  check('phone: chat opens on the conversation LIST', await pb.eval(`!!document.querySelector('.hr-chat-layout:not(.is-chat-open)') && !document.querySelector('.hr-chat-conversation').offsetParent`));
  await pb.eval(`document.querySelector('.hr-chat-thread-row').click(); true`); await sleep(500);
  check('phone: tapping a conversation shows only the conversation', await pb.eval(`!!document.querySelector('.hr-chat-layout.is-chat-open') && !!document.querySelector('.hr-chat-conversation').offsetParent && !document.querySelector('.hr-chat-threads').offsetParent`));
  await pb.eval(`document.querySelector('.hr-chat-back').click(); true`); await sleep(400);
  check('phone: the back arrow returns to the list', await pb.eval(`!document.querySelector('.hr-chat-layout.is-chat-open')`));

  // --- phone chat like WhatsApp: a full-screen conversation, only the messages scroll, the message box stays pinned
  for (let k = 0; k < 14; k++) await api(`/threads/${TID}/messages`, { method: 'POST', token: A.token, json: { text: `padding message ${k} - enough text to make the conversation longer than the screen` } });
  await pb.goto(`${BASE}/hr/chat/${TID}`); await sleep(2200);
  const phoneM = async () => JSON.parse(await pb.eval(`(() => { const de = document.scrollingElement; const msgs = document.querySelector('.hr-chat-messages'); const comp = document.querySelector('.hr-chat-composer'); const r = comp.getBoundingClientRect(); const nav = document.querySelector('.app-navbar'); return JSON.stringify({ docScroll: de.scrollHeight - de.clientHeight, composerVisible: r.bottom <= innerHeight + 1 && r.top >= 0, msgsScrollable: msgs.scrollHeight > msgs.clientHeight, atBottom: Math.abs(msgs.scrollTop + msgs.clientHeight - msgs.scrollHeight) < 6, navHidden: !nav || getComputedStyle(nav).display === 'none', banners: !!document.querySelector('.hr-notify-prompt') && getComputedStyle(document.querySelector('.hr-notify-prompt')).display !== 'none' }); })()`));
  let pm = await phoneM();
  check('phone: an open conversation does not scroll the page, and the message box is pinned in view', pm.docScroll === 0 && pm.composerVisible, JSON.stringify(pm));
  check('phone: it opens at the newest message', pm.msgsScrollable && pm.atBottom);
  check('phone: no app bar or banner sits over the conversation', pm.navHidden && !pm.banners);
  await pb.eval(`document.querySelector('.hr-chat-messages').scrollTop = 0; document.querySelector('.hr-chat-messages').dispatchEvent(new Event('scroll')); true`);
  await sleep(400);
  await api(`/threads/${TID}/messages`, { method: 'POST', token: A.token, json: { text: 'arrived while B was reading older messages' } });
  await sleep(1500);
  check('phone: a new message while reading older ones does not yank the view; a "jump to latest" button appears', await pb.eval(`document.querySelector('.hr-chat-messages').scrollTop < 50 && !!document.querySelector('.hr-chat-jump')`));
  await pb.eval(`document.querySelector('.hr-chat-jump').click(); true`);
  await sleep(1200);
  pm = await phoneM();
  check('phone: tapping it goes to the newest message', pm.atBottom);
  // keyboard: when the visible area shrinks (the keyboard opens) the person stays at the newest message and the box stays in view
  await pb.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 480, deviceScaleFactor: 2, mobile: true });
  await sleep(1000);
  pm = await phoneM();
  check('phone: when the screen gets shorter (keyboard) the message box stays in view and the newest message stays in view', pm.composerVisible && pm.atBottom, JSON.stringify(pm));
  await pb.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 800, deviceScaleFactor: 2, mobile: true });
  await sleep(600);

  // --- the small floating chat panel (bubble button on the HR pages): messages in a row must not merge into each other
  for (const t of ['hii', 'hii', 'hii']) await api(`/threads/${TID}/messages`, { method: 'POST', token: A.token, json: { text: t } });
  await pb.goto(`${BASE}/hr`); await sleep(2500);
  await pb.eval(`document.querySelector('.hr-chat-widget-bubble').click(); true`); await sleep(700);
  await pb.eval(`document.querySelector('.hr-chat-widget-thread-row').click(); true`); await sleep(1500);
  const wgaps = JSON.parse(await pb.eval(`(() => { const bs = [...document.querySelectorAll('.hr-chat-widget-body .hr-chat-bubble')].map((e) => e.getBoundingClientRect()); return JSON.stringify(bs.slice(1).map((r, i) => Math.round(r.top - bs[i].bottom))); })()`));
  check('the floating chat panel keeps a clear gap between messages in a row (they do not merge)', wgaps.length >= 3 && wgaps.every((g) => g >= 6), JSON.stringify(wgaps));

  // --- the WhatsApp-style conversation menu on a phone: every option reachable, nothing cut off
  await pb.goto(`${BASE}/hr/chat/${TID}`); await sleep(2200);
  await pb.eval(`document.querySelector('[aria-label="Conversation options"]').click(); true`); await sleep(500);
  const menu = JSON.parse(await pb.eval(`(() => { const m = document.querySelector('.hr-chat-menu'); const r = m.getBoundingClientRect(); const items = [...m.querySelectorAll('button')].map((b) => b.innerText.trim() || b.getAttribute('aria-label')); return JSON.stringify({ items, top: r.top, bottom: r.bottom, right: r.right, w: innerWidth, h: innerHeight }); })()`));
  const wanted = ['Contact info', 'Search', 'Photos shared', 'Pin chat', 'Mute notifications', 'Export chat', 'Clear chat', 'Delete conversation'];
  check('phone: the conversation menu offers info, search, photos, pin, mute, wallpaper, export, clear and delete', wanted.every((w) => menu.items.includes(w)) && menu.items.some((i) => /Wallpaper/.test(i)), menu.items.join(' | '));
  check('phone: the menu fits on the screen', menu.top >= 0 && menu.bottom <= menu.h && menu.right <= menu.w, JSON.stringify({ top: menu.top, bottom: menu.bottom, right: menu.right }));
  await pb.eval(`[...document.querySelectorAll('.hr-chat-menu button')].find((b) => b.innerText.trim() === 'Contact info').click(); true`); await sleep(600);
  const info = JSON.parse(await pb.eval(`(() => { const i = document.querySelector('.hr-chat-info'); const r = i.getBoundingClientRect(); return JSON.stringify({ w: Math.round(r.width), iw: innerWidth, text: /photos shared/i.test(i.innerText) && /asha/i.test(i.innerText) }); })()`));
  check('phone: Contact info opens full width with the person and the photos section', info.w === info.iw && info.text, JSON.stringify(info));
  await pb.eval(`document.querySelector('[aria-label="Close info"]').click(); true`); await sleep(400);
  await pb.eval(`document.querySelector('[aria-label="Conversation options"]').click(); true`); await sleep(400);
  await pb.eval(`[...document.querySelectorAll('.hr-chat-menu button')].find((b) => b.innerText.trim() === 'Search').click(); true`); await sleep(400);
  await pb.type('input[aria-label="Search in this conversation"]', 'padding message 3 ');
  await sleep(700);
  const found = await pb.eval(`document.querySelector('.hr-chat-search-count').innerText`);
  check('phone: searching in the conversation finds the message and says how many', /1 of 1/.test(found), found);
  check('phone: the found message is marked', await pb.eval(`!!document.querySelector('.hr-chat-bubble.is-current')`));
  await pb.eval(`document.querySelector('[aria-label="Close search"]').click(); true`); await sleep(300);
  await pb.eval(`document.querySelector('[aria-label="Conversation options"]').click(); true`); await sleep(400);
  await pb.eval(`document.querySelector('[aria-label="Wallpaper: Sand"]').click(); true`); await sleep(300);
  check('phone: the chosen wallpaper is applied', (await pb.eval(`getComputedStyle(document.querySelector('.hr-chat-messages')).backgroundColor`)) === 'rgb(239, 234, 226)');
  await pb.eval(`[...document.querySelectorAll('.hr-chat-menu button')].find((b) => /Pin chat/.test(b.innerText)).click(); true`); await sleep(1200);
  await pb.goto(`${BASE}/hr/chat`); await sleep(2000);
  check('phone: a pinned chat shows its pin in the list', await pb.eval(`!!document.querySelector('.hr-chat-thread-row [aria-label="Pinned"]')`));

  // --- group chat: members get it live, an outsider's browser does not
  const D = await mk('Ops', 'Divya');
  const grp = (await api('/threads', { method: 'POST', token: A.token, json: { type: 'group', name: 'Ops floor', participantIds: [String(B.user._id), String(C.user._id)] } })).body.data;
  const pc = await session(C, `${BASE}/hr`);
  const pd = await session(D, `${BASE}/hr/chat`);
  await pb.goto(`${BASE}/hr`); await sleep(2500);
  await api(`/threads/${grp._id}/messages`, { method: 'POST', token: A.token, json: { text: 'group-wide announcement' } });
  const popC = await until('group popup C', async () => (await pc.eval(`document.querySelector('.hr-popup') ? document.querySelector('.hr-popup').innerText : ''`)).includes('group-wide announcement'), 6000).then(() => true).catch(() => false);
  check('group message pops up live for member C', popC);
  const popB = await until('group popup B', async () => (await pb.eval(`document.querySelector('.hr-popup') ? document.querySelector('.hr-popup').innerText : ''`)).includes('group-wide announcement'), 6000).then(() => true).catch(() => false);
  check('group message pops up live for member B (phone)', popB);
  const popText2 = await pc.eval(`document.querySelector('.hr-popup') ? document.querySelector('.hr-popup').innerText : ''`);
  check('group popup shows the group name', /Ops floor/.test(popText2), popText2.replace(/\n/g, ' / '));
  await sleep(800);
  check('an outsider sees nothing: no popup, no bell, no group', !(await pd.eval(`!!document.querySelector('.hr-popup')`)) && !(await pd.eval(`!!document.querySelector('.hr-bell-badge')`)) && !(await pd.text()).includes('Ops floor') && !(await pd.text()).includes('group-wide'));

  // --- other HR events live: announcement -> employee popup; onboarding submission -> admin popup + sidebar badge
  const Admin = await app.makeUser('Admin', { firstName: 'Meera', lastName: 'Admin' });
  const pAdmin = await session(Admin, `${BASE}/hr`);
  await pb.goto(`${BASE}/hr`); await sleep(2500);
  await app.call('/api/hr/announcements', { method: 'POST', token: Admin.token, json: { title: 'Office closed Friday', body: 'Diwali holiday.' } });
  check('an announcement pops up live for an employee', await until('announce popup', async () => (await pb.eval(`document.querySelector('.hr-popup') ? document.querySelector('.hr-popup').innerText : ''`)).includes('Office closed Friday'), 6000).then(() => true).catch(() => false));

  // --- an employee requests leave: the Admin (who has the app open on another page) gets a live popup, and the Leave page lists it
  const leaveRes = (await app.call('/api/hr/leave', { method: 'POST', token: B.token, json: { type: 'casual', fromDate: '2027-01-12', toDate: '2027-01-13', reason: 'Family function' } })).body;
  check('(setup) an employee requests leave', leaveRes.success === true, leaveRes.message || '');
  const allPopups = `[...document.querySelectorAll('.hr-popup')].map((p) => p.innerText.replace(/\\n/g, ' / ')).join(' || ')`;
  const gotLeavePopup = await until('leave popup', async () => /casual leave.*tap to review/i.test(await pAdmin.eval(allPopups)), 6000).then(() => true).catch(() => false);
  check('the Admin gets a live popup for the leave request', gotLeavePopup, gotLeavePopup ? '' : `popups: ${await pAdmin.eval(allPopups)} | url ${await pAdmin.eval('location.pathname')}`);
  const leavePop = await pAdmin.eval(allPopups);
  check('...naming who asked and for what', /Bhavna/.test(leavePop) && /Casual leave/.test(leavePop), leavePop);
  await pAdmin.eval(`[...document.querySelectorAll('.hr-popup')].find((p) => /casual leave/i.test(p.innerText))?.querySelector('.btn-primary')?.click(); true`);
  await until('leave page', async () => (await pAdmin.eval('location.pathname')) === '/hr/leave', 8000).catch(() => {});
  check('tapping View opens the Leave page with the request waiting for approval', await until('request listed', async () => /Bhavna/.test(await pAdmin.text()) && /Family function/.test(await pAdmin.text()), 8000).then(() => true).catch(() => false));
  check('"Earned" is not offered as a leave type', !(await pAdmin.eval(`[...document.querySelectorAll('select option')].some((o) => o.textContent.trim() === 'Earned')`)));
  await pAdmin.goto(`${BASE}/hr`); await sleep(1500);

  const E = await app.makeUser('Sales', { firstName: 'Esha', lastName: 'Newjoiner' });
  const up = async () => (await app.call(mediaPath('hr_onboarding'), { method: 'POST', token: E.token, form: photoForm({ image: fakeImage.jpeg(800, 600, 1000) }) })).body.data.token;
  const photoUp = async () => (await app.call(mediaPath('hr_onboarding'), { method: 'POST', token: E.token, form: photoForm({ image: fakeImage.jpeg(640, 640, 2500) }) })).body.data.token;
  const docs = { aadharDocToken: await up(), panDocToken: await up(), educationDocToken: await up(), photoToken: await photoUp() };
  const submit = (await app.call('/api/hr/onboarding', { method: 'POST', token: E.token, json: { aadharNumber: '2345 6789 0124', panNumber: 'ABCDE1234F', personalEmail: 'esha@example.com', mobile: '9876543210', parentsMobile: '9876500000', bloodGroup: 'O+', currentAddress: '123 Main Street, Mumbai', ...docs } })).body;
  check('(setup) a new employee submits onboarding', submit.success === true, submit.message || '');
  const adminPop = await until('admin popup', async () => (await pAdmin.eval(`document.querySelector('.hr-popup') ? document.querySelector('.hr-popup').innerText : ''`)).includes('onboarding'), 6000).then(() => true).catch(() => false);
  check('the Admin gets a live popup for the new onboarding submission', adminPop);
  check('the Admin sidebar shows the waiting count on "Onboarding"', await until('badge', async () => (await pAdmin.eval(`(document.querySelector('.sidebar-count-badge') || {}).innerText`)) === '1', 6000).then(() => true).catch(() => false));
  await pAdmin.goto(`${BASE}/hr/onboarding`); await sleep(1500);
  check('the Onboarding page lists the new person as New', (await pAdmin.text()).includes('Esha') && (await pAdmin.text()).includes('New'));
  const pe = await session(E, `${BASE}/hr`); await sleep(2500);
  await pAdmin.eval(`[...document.querySelectorAll('button')].find((b) => b.innerText.trim() === 'Approve').click(); true`);
  check('approving notifies the employee live', await until('verified popup', async () => (await pe.eval(`document.querySelector('.hr-popup') ? document.querySelector('.hr-popup').innerText : ''`)).includes('verified'), 6000).then(() => true).catch(() => false));

  // --- the whole HR module: every page for an Admin and for an employee renders, with no 404 / crash / console errors
  const routesAdmin = ['/hr', '/hr/onboarding', '/hr/attendance', '/hr/leave', '/hr/tasks', '/hr/employees', '/hr/payroll', '/hr/reports', '/hr/announcements', '/hr/chat', '/hr/chat-audit', '/hr/settings'];
  const routesEmployee = ['/hr', '/hr/attendance', '/hr/leave', '/hr/tasks', '/hr/payroll', '/hr/reports', '/hr/announcements', '/hr/chat'];
  for (const [who, page, routes] of [['Admin', pAdmin, routesAdmin], ['Employee (phone)', pb, routesEmployee]]) {
    for (const route of routes) {
      page.consoleMsgs.length = 0;
      await page.goto(`${BASE}${route}`);
      await until('page finished loading', async () => !/Verifying security|Loading/.test((await page.text()).slice(0, 400)), 12000).catch(() => {});
      await sleep(600);
      const body = await page.text();
      const bad = /Return to Dashboard|Something went wrong|Cannot read|is not defined|Unexpected token/.test(body) || body.trim().length < 40;
      const errs = page.consoleMsgs.filter((m) => m.startsWith('error') && !/Failed to load resource/.test(m));
      check(`${who}: ${route} renders`, !bad && errs.length === 0, bad ? body.slice(0, 80).replace(/\n/g, ' ') : errs.length ? errs[0].slice(0, 120) : '');
    }
  }

  // --- chat needs no HR onboarding: a brand-new user who never enrolled can use it like anybody else
  const ninaUser = await app.makeUser('Sales', { firstName: 'Nina', lastName: 'Notenrolled' }); // hrStatus: not_started
  const pNina = await session(ninaUser, `${BASE}/hr/chat`);
  await until('chat page', async () => /New chat/.test(await pNina.text()), 12000).catch(() => {});
  const ninaBody = await pNina.text();
  check('someone who never enrolled sees the Chat page, not "Complete HR onboarding first"', /New chat/.test(ninaBody) && !/Complete HR onboarding first/.test(ninaBody));
  const toNina = (await api('/threads', { method: 'POST', token: A.token, json: { participantIds: [String(ninaUser.user._id)] } })).body.data;
  const ninaWelcome = (await api(`/threads/${toNina._id}/messages`, { method: 'POST', token: A.token, json: { text: 'Welcome - no enrolment needed' } })).body;
  check('a colleague can message them', ninaWelcome.success === true, ninaWelcome.message || '');
  check('the message reaches them live, without a refresh', await until('live to N', async () => (await pNina.text()).includes('Welcome - no enrolment needed'), 8000).then(() => true).catch(() => false));
  await pNina.eval(`document.querySelector('.hr-chat-thread-row').click(); true`);
  await sleep(800);
  await pNina.type('input[placeholder="Write a message…"]', 'Thanks, I can reply too');
  await pNina.click(`document.querySelector('button[aria-label="Send message"]').click(); true`);
  const ninaReplyReached = await until('reply to A', async () => ((await api(`/threads/${toNina._id}/messages`, { token: A.token })).body.data || []).some((m) => m.text === 'Thanks, I can reply too'), 8000).then(() => true).catch(() => false);
  check('they can reply from their screen, and the colleague receives it', ninaReplyReached);
  const ninaPeople = (await api('/people', { token: ninaUser.token })).body.data || [];
  check('they can find every colleague, enrolled or not, to start new chats', ninaPeople.length >= 4, `${ninaPeople.length} people`);

  // --- Admin on a phone: the Chat Audit shows the conversation list, then the chosen conversation full-width with a way back
  const pAudit = await session(Admin, `${BASE}/hr/chat-audit`, 390, 800);
  await until('audit list', async () => (await pAudit.eval(`document.querySelectorAll('.hr-chat-thread-row').length`)) >= 1, 12000).catch(() => {});
  check('phone audit: opens on the list of conversations, with the conversation pane hidden', await pAudit.eval(`!!document.querySelector('.hr-chat-audit-layout:not(.is-chat-open)') && !document.querySelector('.hr-chat-audit-layout .hr-chat-conversation').offsetParent && !!document.querySelector('.hr-chat-threads').offsetParent`));
  await pAudit.eval(`document.querySelector('.hr-chat-thread-row').click(); true`); await sleep(1200);
  const au = JSON.parse(await pAudit.eval(`(() => { const msgs = document.querySelector('.hr-chat-audit-layout .hr-chat-messages'); const conv = document.querySelector('.hr-chat-audit-layout .hr-chat-conversation'); const r = conv.getBoundingClientRect(); return JSON.stringify({ open: !!document.querySelector('.hr-chat-audit-layout.is-chat-open'), convVisible: !!conv.offsetParent, listHidden: !document.querySelector('.hr-chat-threads').offsetParent, fits: r.left >= 0 && r.right <= innerWidth + 1, text: msgs ? msgs.innerText.length : 0, msgsHeight: msgs ? msgs.clientHeight : 0, back: !!document.querySelector('.hr-chat-audit-layout .hr-chat-back') && !!document.querySelector('.hr-chat-audit-layout .hr-chat-back').offsetParent, docScroll: document.scrollingElement.scrollWidth - document.scrollingElement.clientWidth }); })()`));
  check('phone audit: tapping a conversation shows its messages full-width (readable, nothing hidden or off-screen)', au.open && au.convVisible && au.listHidden && au.fits && au.text > 20 && au.msgsHeight > 150 && au.docScroll <= 1, JSON.stringify(au));
  check('phone audit: the back arrow returns to the list', au.back && (await pAudit.eval(`document.querySelector('.hr-chat-audit-layout .hr-chat-back').click(); true`)) && (await sleep(400), await pAudit.eval(`!document.querySelector('.hr-chat-audit-layout.is-chat-open') && !!document.querySelector('.hr-chat-threads').offsetParent`)));

  // --- Admin on a phone: Employee Management is one compact row per person, filters fit, and the details open as a bottom sheet
  const pEmp = await session(Admin, `${BASE}/hr/employees`, 390, 800);
  await until('employee cards', async () => (await pEmp.eval(`document.querySelectorAll('.hr-emp-card').length`)) >= 3, 12000).catch(() => {});
  const shot = async (page, name) => { if (!process.env.E2E_SHOT_DIR) return; const r = await page.send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(process.env.E2E_SHOT_DIR, name), Buffer.from(r.result.data, 'base64')); };
  await shot(pEmp, 'employees-phone.png');
  const em = JSON.parse(await pEmp.eval(`(() => { const cards = [...document.querySelectorAll('.hr-emp-card')]; const c = cards[0].getBoundingClientRect(); const tabs = [...document.querySelectorAll('.hr-emp-presence-tab')].map((x) => x.getBoundingClientRect()); const search = document.querySelector('.hr-emp-search').getBoundingClientRect(); return JSON.stringify({ n: cards.length, cardWidth: Math.round(c.width), cardHeight: Math.round(c.height), oneColumn: new Set(cards.map((x) => Math.round(x.getBoundingClientRect().left))).size === 1, sideways: document.scrollingElement.scrollWidth - document.scrollingElement.clientWidth, tabsOneRow: new Set(tabs.map((x) => Math.round(x.top))).size === 1 && tabs.every((x) => x.right <= innerWidth), searchFull: search.width > 300 && search.right <= innerWidth }); })()`));
  check('phone employees: one person per row, compact, filters fit the screen, nothing scrolls sideways', em.n >= 3 && em.oneColumn && em.cardHeight <= 130 && em.sideways <= 1 && em.tabsOneRow && em.searchFull, JSON.stringify(em));
  await pEmp.eval(`document.querySelector('.hr-emp-card').click(); true`); await sleep(500);
  await shot(pEmp, 'employees-phone-details.png');
  const fl = JSON.parse(await pEmp.eval(`(() => { const f = document.querySelector('.hr-emp-flyout'); const r = f.getBoundingClientRect(); return JSON.stringify({ bottomSheet: getComputedStyle(f).position === 'fixed', inView: r.left >= 0 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1 && r.top >= 0 }); })()`));
  check('phone employees: tapping a person opens their details as a sheet in view (not far below the list)', fl.bottomSheet && fl.inView, JSON.stringify(fl));

  // --- Admin: Settings -> Download all app data (the real endpoint, real tables), and nobody else sees the card
  const pSet = await session(Admin, `${BASE}/hr/settings`);
  await until('export card', async () => /Download all app data/.test(await pSet.text()), 12000).catch(() => {});
  check('Settings shows the "Download all app data" card to an Admin, with both buttons', /Download all app data/.test(await pSet.text()) && /Download Excel/.test(await pSet.text()) && /Download single CSV/.test(await pSet.text()));
  const dl = await pSet.eval(`(async () => { const r = await fetch('/api/data-export', { headers: { Authorization: 'Bearer ' + localStorage.getItem('7heaven_token') } }); const j = await r.json(); return JSON.stringify({ ok: j.success, tables: (j.collections || []).length, users: ((j.collections || []).find((c) => c.name === 'users') || {}).count, hasHash: (((j.collections || []).find((c) => c.name === 'users') || {}).rows || []).every((u) => /^[$]2[aby][$]/.test(u.password || '')) }); })()`);
  const dlj = JSON.parse(dl);
  check('the endpoint returns every table and the people\'s scrambled passwords to an Admin', dlj.ok && dlj.tables >= 5 && dlj.users >= 5 && dlj.hasHash, dl);
  await pSet.goto(`${BASE}/settings`);
  await until('crm settings', async () => /Download all app data/.test(await pSet.text()), 12000).catch(() => {});
  check('the CRM\'s own Settings page (sidebar > Administration > Settings) has the download card for an Admin', /Download all app data/.test(await pSet.text()) && await pSet.eval(`!![...document.querySelectorAll('.sidebar-link')].find((a) => a.innerText.trim() === 'Settings')`));
  const pSales = await session(C, `${BASE}/hr/settings`);
  await sleep(2500);
  check('a Sales user never sees the card', !/Download all app data/.test(await pSales.text()));
  await pSales.goto(`${BASE}/settings`); await sleep(2000);
  check('...nor on the CRM Settings page, which has no Settings link for them', !/Download all app data/.test(await pSales.text()) && !(await pSales.eval(`!![...document.querySelectorAll('.sidebar-link')].find((a) => a.innerText.trim() === 'Settings')`)));
} catch (e) {
  if (e.message !== '__done') { log('ABORTED:', e.message); results.push(['harness completed', false]); }
} finally {
  log(`\n${results.filter((r) => r[1]).length}/${results.length} checks passed`);
  browsers.forEach((b) => b.kill());
  await sleep(500);
  process.exit(results.every((r) => r[1]) ? 0 : 1);
}
