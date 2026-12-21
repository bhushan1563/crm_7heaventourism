// The address people open the app at (https://crm.example.com), set by an Admin in HR Settings. Emails use it to link
// straight into the app. Stored without a trailing slash; only plain http(s) addresses are accepted.

/** What an Admin typed -> the address to store, or a plain-words error. Empty is allowed (no links in emails). */
export const cleanAppUrl = (value) => {
  const text = String(value ?? '').trim();
  if (!text) return { value: '' };
  if (text.length > 200) return { error: 'The app address is too long.' };
  let url;
  try { url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`); } catch { return { error: 'The app address does not look like a web address (for example https://crm.yourcompany.in).' }; }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return { error: 'The app address must start with https:// (or http://).' };
  if (!url.hostname.includes('.') && url.hostname !== 'localhost') return { error: 'The app address needs a full domain name, for example https://crm.yourcompany.in.' };
  return { value: `${url.protocol}//${url.host}${url.pathname.replace(/\/+$/, '')}` };
};

const escapeHtml = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** A "Open 7Heaven" button/link paragraph for an email, or '' when no app address is set. */
export const appLinkHtml = (base, path = '/', label = 'Open 7Heaven') => {
  if (!base) return '';
  const href = `${base}${path.startsWith('/') ? path : `/${path}`}`;
  return `<p><a href="${escapeHtml(href)}" style="display:inline-block;padding:10px 18px;background:#0a2742;color:#e6cb7e;text-decoration:none;border-radius:6px;font-weight:600">${escapeHtml(label)}</a></p><p style="font-size:12px;color:#666">Or copy this address into your browser: ${escapeHtml(href)}</p>`;
};
