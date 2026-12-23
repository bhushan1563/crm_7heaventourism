// Renders sample visiting cards / letterheads to PNG with headless Chrome, for the scanner tests (backend/test/fixtures/cards).
// Usage: node scripts/make-card-fixtures.mjs   (needs Chrome; the PNGs are committed, so this only runs when a card is added)
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import { spawnSync } from 'node:child_process';
const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => fs.existsSync(p));
const OUT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '../backend/test/fixtures/cards');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cards-'));
const card = (css, body, w = 1050, h = 600) => ({ w, h, html: `<html><head><meta charset="utf-8"><style>*{box-sizing:border-box;margin:0}body{width:${w}px;height:${h}px;font-family:Arial,Helvetica,sans-serif;${css}}</style></head><body>${body}</body></html>` });
const cards = {
  'india-dmc': card('background:#fff;color:#1a1a1a;padding:44px 56px', `
    <div style="font-size:40px;font-weight:700;color:#0b3d6b">Himalayan Holidays Pvt. Ltd.</div>
    <div style="font-size:20px;color:#666;margin-top:4px">Domestic &amp; International Tour Operators</div>
    <div style="margin-top:44px;font-size:34px;font-weight:700">Rajesh Kumar Sharma</div>
    <div style="font-size:21px;color:#444">Director - Operations</div>
    <div style="margin-top:30px;font-size:24px;line-height:1.55">
      Mob: +91 98765 43210 / +91 98250 11122<br>Tel: 0265-2345678<br>
      Email: rajesh@himalayanholidays.in<br>info@himalayanholidays.in<br>www.himalayanholidays.in</div>
    <div style="margin-top:18px;font-size:19px;color:#555">12, Alkapuri Society, Vadodara 390007, Gujarat</div>`),
  'dubai-llc': card('background:#14213d;color:#fff;padding:50px 60px', `
    <div style="font-size:38px;font-weight:700;color:#fca311">DESERT GOLD TOURISM LLC</div>
    <div style="margin-top:50px;font-size:34px;font-weight:700">Ahmed Al Mansoori</div>
    <div style="font-size:22px;color:#cfd8e8">Sales Manager</div>
    <div style="margin-top:34px;font-size:25px;line-height:1.6">T: +971 4 123 4567<br>M: +971 50 123 4567<br>E: ahmed.m@desertgold.ae<br>W: www.desertgold.ae</div>
    <div style="margin-top:16px;font-size:19px;color:#cfd8e8">Office 504, Business Bay, Dubai, UAE</div>`),
  'swiss-ag': card('background:#f4f1ea;color:#222;padding:48px 60px;font-family:Georgia,serif', `
    <div style="font-size:40px;font-weight:700;letter-spacing:1px">Alpine Journeys AG</div>
    <div style="margin-top:46px;font-size:32px">Anna Mueller</div>
    <div style="font-size:21px;font-style:italic;color:#555">Head of Product</div>
    <div style="margin-top:32px;font-size:24px;line-height:1.6">+41 44 123 45 67<br>+41 79 555 12 34<br>anna.mueller@alpinejourneys.ch<br>www.alpinejourneys.ch</div>
    <div style="margin-top:14px;font-size:19px">Bahnhofstrasse 21, 8001 Zurich, Switzerland</div>`),
  'minimal-gmail': card('background:#fff;color:#111;padding:60px 70px', `
    <div style="font-size:46px;font-weight:700">Priya Nair</div>
    <div style="font-size:24px;color:#555;margin-top:6px">Sharma &amp; Sons Travel Agency</div>
    <div style="margin-top:60px;font-size:27px;line-height:1.7">9876543210<br>priya.travels92@gmail.com<br>Kochi, Kerala</div>`),
  'letterhead': card('background:#fff;color:#111;padding:46px 60px', `
    <div style="font-size:30px;font-weight:700;text-align:center">BLUE LAGOON RESORTS PVT LTD</div>
    <div style="text-align:center;font-size:18px;color:#555;margin-top:6px">Calangute Beach Road, Goa 403516</div>
    <hr style="margin:26px 0;border:1px solid #999">
    <div style="font-size:25px;line-height:1.8">Company: Blue Lagoon Resorts Pvt Ltd<br>Contact Person: Mr. Anil Desai<br>Phone: (022) 2456 7890 / 98200 12345<br>E-mail: reservations@bluelagoon.co.in<br>Website: www.bluelagoon.co.in</div>`),
  'icons-twocol': card('background:#0f766e;color:#fff;padding:50px 60px', `
    <div style="display:flex;gap:50px"><div style="flex:1">
      <div style="font-size:40px;font-weight:800">Meera Iyer</div>
      <div style="font-size:21px;margin-top:4px;color:#ccfbf1">Founder &amp; CEO</div>
      <div style="font-size:30px;font-weight:700;margin-top:60px">Coastal Escapes Travel Co.</div></div>
      <div style="flex:1;font-size:23px;line-height:2">&#9990; +91 99887 76655<br>&#9993; meera@coastalescapes.com<br>&#9993; bookings@coastalescapes.com<br>&#127760; coastalescapes.com<br>&#8962; Fort, Mumbai 400001</div></div>`),
};
// "Photo" versions of cards: tilted on a table, soft focus, dim, noisy, and small - what a phone camera really gives.
const photo = (name, { rot = -3, blur = 0.7, contrast = 0.8, bright = 0.9, w = 900, h = 640, scale = 0.72 } = {}) => {
  const src = cards[name];
  return {
    w, h, html: `<html><head><meta charset="utf-8"><style>*{margin:0}body{width:${w}px;height:${h}px;background:#6b5a48;overflow:hidden;position:relative}
      .t{position:absolute;left:${(w - src.w * scale) / 2}px;top:${(h - src.h * scale) / 2}px;width:${src.w}px;height:${src.h}px;transform:scale(${scale}) rotate(${rot}deg);transform-origin:top left;box-shadow:0 12px 40px rgba(0,0,0,.5)}
      iframe{border:0;width:${src.w}px;height:${src.h}px}
      .n{position:absolute;inset:0;filter:url(#noise);opacity:.18;mix-blend-mode:multiply}
      .all{position:absolute;inset:0;filter:blur(${blur}px) contrast(${contrast}) brightness(${bright})}</style></head>
      <body><svg width="0" height="0"><filter id="noise"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2"/><feColorMatrix type="saturate" values="0"/></filter></svg>
      <div class="all"><div class="t"><iframe srcdoc="${src.html.replace(/"/g, '&quot;')}"></iframe></div></div><div class="n"></div></body></html>`
  };
};
Object.assign(cards, {
  'photo-india-tilted': photo('india-dmc', { rot: -4, blur: 0.8, contrast: 0.75, bright: 0.85 }),
  'photo-dubai-small': photo('dubai-llc', { rot: 3, blur: 0.9, contrast: 0.8, bright: 0.9, w: 760, h: 520, scale: 0.62 }),
  'photo-letterhead': photo('letterhead', { rot: 2, blur: 0.6, contrast: 0.85, bright: 0.95 }),
  'photo-icons-dim': photo('icons-twocol', { rot: -2, blur: 0.7, contrast: 0.7, bright: 0.8 })
});
for (const [name, c] of Object.entries(cards)) {
  const html = path.join(tmp, `${name}.html`); fs.writeFileSync(html, c.html);
  const png = path.join(OUT, `${name}.png`);
  const r = spawnSync(CHROME, ['--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars', `--window-size=${c.w},${c.h}`, `--screenshot=${png}`, `file:///${html.replace(/\\/g, '/')}`], { stdio: 'ignore' });
  console.log(name, r.status, fs.existsSync(png) ? fs.statSync(png).size : 'MISSING');
}
fs.rmSync(tmp, { recursive: true, force: true });
