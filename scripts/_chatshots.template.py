import sys
s=open('scripts/e2e-live.mjs',encoding='utf-8').read()
head=s[:s.index("const results = [];")]
head=head.replace("const MODE = process.argv[2] || 'full';","const MODE = 'chatshots';")
head=head.replace("const DIST = path.resolve(process.argv[3] || path.join(HERE, '../frontend/dist'));","const DIST = path.resolve(process.argv[2] || path.join(HERE, '../frontend/dist'));")
head=head.replace("    consoleMsgs,\n    async eval(expr)","    consoleMsgs,\n    send,\n    async eval(expr)")
tail=r"""
const OUT = process.argv[3]; const TAG = process.argv[4] || 'before';
const PHONE_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36';
// a lively conversation: many messages both ways, one photo, one long text
const texts = ['Hi!', 'Are you free for a call?', 'Yes, give me 5 minutes', 'Sure, no problem', 'Sent the quotation for Bhutan - please check', 'Looks good. Can we add a day in Paro?', 'Of course 👍', 'I will update the itinerary and send it again tonight', 'Thanks!', 'Also the client asked about visa for 8 pax', 'Checking now', 'It takes 5-7 working days normally', 'Perfect', 'Please share the passports', 'Will do', 'And the hotel confirmation?', 'Pending from their side, I will chase today', 'Great, keep me posted', '🙏', 'Hello again, any update?'];
for (let i = 0; i < texts.length; i++) await api(`/threads/${TID}/messages`, { method: 'POST', token: i % 2 ? B.token : A.token, json: { text: texts[i] } });
const photo = (await app.call(mediaPath('hr_chat'), { method: 'POST', token: B.token, form: photoForm({ image: fakeImage.jpeg(800, 600, 1000) }) })).body.data;
await api(`/threads/${TID}/messages`, { method: 'POST', token: B.token, json: { attachments: [photo], text: 'Photo of the hotel' } });
const b = await launch(390, 800);
const page = await openPage(b.port);
await page.send('Emulation.setUserAgentOverride', { userAgent: PHONE_UA, platform: 'Android' });
await page.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 800, deviceScaleFactor: 2, mobile: true });
await page.send('Emulation.setTouchEmulationEnabled', { enabled: true });
await page.login(A, `${BASE}/hr/chat`);
await until('chat list', async () => (await page.text()).includes('Bhavna'), 20000);
// get past the phone setup screen if it shows
await page.eval(`(() => { try { sessionStorage.setItem('setup-gate-done', '1'); } catch (e) {} return true; })()`);
await page.goto(`${BASE}/hr/chat`);
await until('chat list 2', async () => (await page.text()).includes('Bhavna'), 20000);
await sleep(1200);
const shot = async (name) => { const r = await page.send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(OUT, `chat-${TAG}-${name}.png`), Buffer.from(r.result.data, 'base64')); };
await shot('list');
await page.eval(`document.querySelector('.hr-chat-thread-row').click(); true`);
await sleep(1500);
await shot('conversation');
const m = await page.eval(`(() => { const de = document.scrollingElement; const msgs = document.querySelector('.hr-chat-messages'); const comp = document.querySelector('.hr-chat-composer'); const r = comp ? comp.getBoundingClientRect() : null; return JSON.stringify({ docScroll: de.scrollHeight - de.clientHeight, innerH: innerHeight, msgsScroll: msgs ? msgs.scrollHeight - msgs.clientHeight : null, msgsAtBottom: msgs ? Math.abs(msgs.scrollTop + msgs.clientHeight - msgs.scrollHeight) < 4 : null, composerBottom: r ? Math.round(r.bottom) : null, composerVisible: r ? r.bottom <= innerHeight + 1 && r.top >= 0 : null }); })()`);
log('METRICS', m);
browsers.forEach((x) => x.kill()); process.exit(0);
"""
open('scripts/_chatshots.mjs','w',encoding='utf-8').write(head+tail)
