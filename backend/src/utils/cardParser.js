// Turns the text read from a visiting card, letterhead or document into a contact: name, designation, company, ALL emails, ALL
// phone numbers (mobile, landline, international, toll-free), website, address, city and country.
//
// Rules this module keeps:
//  - It only reports what the text says. A field it cannot find is an empty string / empty list - never a made-up default.
//  - Everything found is kept (every email, every number), so nothing on the card is lost; the first/best of each is also given
//    as the "primary" one to fill forms with.
//  - Text from OCR is imperfect, so it is tolerated: spaces inside emails ("john . doe @ gmail . com"), "[at]" / "(dot)",
//    an @ read as © or ®, digits split by spaces, icons read as stray symbols, two columns read as one line.

// ---------- small helpers ----------
const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const titleCase = (s) => s.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase());

const DESIGNATION_RE = /\b(manager|director|ceo|cto|coo|cfo|cmo|founder|co-?founder|owner|proprietor|partner|executive|head|consultant|officer|president|vice president|vp|chairman|chairperson|managing|sales|marketing|operations|reservations?|associate|advis[eo]r|engineer|developer|coordinator|specialist|lead|supervisor|agent|representative|assistant|secretary|accountant|analyst|designer|principal|general manager|gm)\b/i;

const LEGAL_RE = /\b(pvt\.?|private|ltd\.?|limited|llp|llc|l\.l\.c\.?|inc\.?|incorporated|corp\.?|corporation|gmbh|ag|sa|s\.a\.|fz[- ]?llc|fze|fzc|fzco|pte\.?|pty|plc|co\.|company|& ?sons?|& ?co\.?|and ?sons?|and ?co\.?)(?=\W|$)/i;
const BUSINESS_RE = /\b(travels?|tours?|tourism|holidays?|vacations?|voyages?|journeys?|trips?|expeditions?|adventures?|safaris?|resorts?|hotels?|hospitality|villas?|retreats?|stays?|agency|aviation|airways?|airlines?|cruises?|dmc|enterprises?|industries|solutions|services|consult\w*|technolog\w*|tech|systems|associates|group|international|global|exports?|imports?|trading|foundation|studios?|ventures|logistics|cabs|transport|concierge|events?|hospitals?|clinic|academy|institute|school|bank|insurance|realty|builders|constructions?|motors|foods?|textiles?|pharma\w*|laboratories|labs?)\b/i;
const COMPANY_LABEL_RE = /^(?:company|organi[sz]ation|firm|employer|agency|business|co\.?)(?:\s*name)?\s*[:\-]\s*/i;
const NAME_LABEL_RE = /^(?:contact\s*person|contact\s*name|contact|name|guest|attn\.?|attention|person|representative|rep)\s*[:\-]\s*/i;
const HONORIFIC_RE = /^(?:mr|mrs|ms|miss|dr|prof|shri|smt|sri)\.?\s+/i;
const ADDRESS_RE = /\b(road|rd\.?|street|st\.|floor|flr|plot|sector|building|bldg|tower|towers|nagar|marg|lane|suite|block|society|colony|complex|avenue|ave\.?|boulevard|blvd|chowk|circle|cross|main|highway|park|plaza|mall|bazaar|market|opp\.?|opposite|near|behind|above|office|shop|unit|level|strasse|straße|platz|gasse|via|piazza)\b/i;

const LABEL_ONLY_RE = /^(?:e-?mail|email|mail|mob(?:ile)?|cell|tel(?:ephone)?|ph(?:one)?|phone|fax|web(?:site)?|url|www|address|add|office|resi(?:dence)?|whatsapp|wa|contact|c|e|m|t|w|p|f|o|a)\s*[:.\-]?$/i;

// ---------- normalising OCR text ----------
// A card is a few dozen short lines. Capping the size first keeps every pattern below fast whatever arrives (a page of
// garbage, one enormous line), instead of letting a hostile or broken upload tie the server up.
const MAX_CHARS = 20000;
const MAX_LINES = 150;
const MAX_LINE = 300;
const normalise = (text) => String(text == null || typeof text === 'object' ? '' : text).slice(0, MAX_CHARS)
  .replace(/\r\n?/g, '\n')
  .replace(/[\u00a0\u2007\u202f]/g, ' ')
  .replace(/[\u2010-\u2015\u2212]/g, '-')
  .replace(/[“”]/g, '"')
  .replace(/[‘’]/g, "'")
  .replace(/[|│¦]/g, ' ')
  .split('\n')
  .map((l) => l.replace(/[ \t]+/g, ' ').trim().slice(0, MAX_LINE))
  .filter(Boolean)
  .slice(0, MAX_LINES);

// ---------- emails ----------
const EMAIL_RE = /[A-Za-z0-9](?:[A-Za-z0-9._%+-]*[A-Za-z0-9])?@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,24}/g;

const LOCAL_CHAR = /[A-Za-z0-9._%+-]/;
const SEPARATOR = /[._-]/;

/** Joins an address that OCR spread over spaces ("john . doe @ gmail . com") and fixes "[at]", "(dot)" and an @ read as © or ®.
 * Works by walking out from each "@" (no backtracking patterns), and joins only when the pieces really form an address -
 * so "Travel Co. @ coastalescapes.com", where a globe icon was read as "@", is left alone. */
const repairEmails = (input) => {
  let line = String(input)
    .replace(/\s*[\[(]\s*at\s*[\])]\s*/gi, '@')
    .replace(/\s*[\[(]\s*dot\s*[\])]\s*/gi, '.')
    .replace(/([A-Za-z0-9])\s*[©®]\s*([A-Za-z0-9-]+\.[A-Za-z]{2,})/g, '$1@$2');
  let out = '';
  let from = 0;
  for (;;) {
    const at = line.indexOf('@', from);
    if (at < 0) break;
    // left: the address's local part, allowing a space only next to . _ -
    let i = at - 1;
    while (i >= 0 && line[i] === ' ') i -= 1;
    const localEnd = i + 1;
    while (i >= 0) {
      const c = line[i];
      if (LOCAL_CHAR.test(c)) i -= 1;
      else if (c === ' ' && (SEPARATOR.test(line[i - 1] || '') || SEPARATOR.test(line[i + 1] || ''))) i -= 1;
      else break;
    }
    const localStart = Math.max(i + 1, from);
    const local = line.slice(localStart, localEnd).replace(/\s+/g, '');
    // right: the domain, allowing a space only next to a dot
    let k = at + 1;
    while (k < line.length && line[k] === ' ') k += 1;
    const domStart = k;
    while (k < line.length) {
      const c = line[k];
      if (/[A-Za-z0-9.-]/.test(c)) k += 1;
      else if (c === ' ' && (line[k - 1] === '.' || line[k + 1] === '.')) k += 1;
      else break;
    }
    let domain = line.slice(domStart, k).replace(/\s+/g, '').replace(/[.-]+$/, '');
    // the last dot read as a space at the end of the line: "name@company in", "name@company co in", "name@company com"
    if (!/\.[A-Za-z]{2,24}$/.test(domain)) {
      const tail = line.slice(k).match(/^\s+((?:co|com|org|net)\s+(?:in|uk|ae|za|nz)|com|net|org|in|ae|ch|uk|io|co|info|travel|tours)\s*[.,;)]*\s*$/i);
      if (tail) { domain = `${domain}.${tail[1].trim().split(/\s+/).join('.')}`; k = line.length; }
    }
    const valid = /^[A-Za-z0-9]/.test(local) && /[A-Za-z0-9]$/.test(local) && /^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,24}$/.test(domain);
    if (valid) {
      out += `${line.slice(from, localStart)}${local}@${domain}`;
      from = domStart + (line.slice(domStart, k).replace(/[.-]+$/, '').length);
    } else {
      out += line.slice(from, at + 1);
      from = at + 1;
    }
  }
  out += line.slice(from);
  return out.replace(/([A-Za-z0-9-]+)\s+\.\s*(com|in|net|org|ae|ch|uk|io)\b/gi, '$1.$2');
};

const extractEmails = (lines) => {
  const seen = new Set();
  const out = [];
  for (const raw of lines) {
    for (const m of repairEmails(raw).match(EMAIL_RE) || []) {
      const email = m.toLowerCase().replace(/[.,;:]+$/, '');
      const tld = email.split('.').pop();
      // a one-letter name before the @ is almost always a fragment the OCR split off ("ahmed m@..."), not an address
      if (tld.length < 2 || email.split('@')[0].length < 2 || seen.has(email)) continue;
      seen.add(email);
      out.push(email);
    }
  }
  return out;
};

const GENERIC_LOCALS = /^(info|sales|contact|support|admin|enquir(?:y|ies)|inquir(?:y|ies)|hello|hi|office|mail|reservations?|bookings?|reservation|accounts?|hr|team|help|service|marketing|ops|operations|travel|tours|care|query)$/i;
const FREE_MAIL = /^(gmail|googlemail|yahoo|ymail|outlook|hotmail|live|msn|rediffmail|rediff|icloud|me|aol|proton|protonmail|zoho|gmx|mail|yandex)$/i;

// ---------- website ----------
const WEB_RE = /\b(?:https?:\/\/)?(?:www\.)[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+(?:\/[^\s,;]*)?|\bhttps?:\/\/[^\s,;]+/gi;
const BARE_DOMAIN_RE = /\b[A-Za-z0-9][A-Za-z0-9-]{1,40}\.(?:com|in|co\.in|net|org|ae|ch|co\.uk|uk|io|travel|tours|holiday|holidays|co|info|biz|asia|lk|np|sg|my|th|de|fr|it|es)\b(?:\/[^\s,;]*)?/gi;

const extractWebsite = (lines, emails) => {
  const emailDomains = new Set(emails.map((e) => e.split('@')[1]));
  const fromEmail = (d) => emailDomains.has(d.toLowerCase().replace(/^www\./, ''));
  for (const raw of lines) {
    const line = repairEmails(raw).replace(EMAIL_RE, ' ');
    const labelled = /(?:^|\s)(?:w|web|website|url|site|visit us)\s*[:.\-]/i.test(line);
    const direct = line.match(WEB_RE);
    if (direct) return direct[0].replace(/^https?:\/\//i, '').replace(/[.,;]+$/, '').toLowerCase();
    if (labelled) {
      const bare = line.match(BARE_DOMAIN_RE);
      if (bare && !fromEmail(bare[0])) return bare[0].replace(/[.,;]+$/, '').toLowerCase();
    }
  }
  // a bare domain on its own line, as long as it is not just the domain of an email address
  for (const raw of lines) {
    const line = repairEmails(raw).replace(EMAIL_RE, ' ').trim();
    const bare = line.match(BARE_DOMAIN_RE);
    if (bare && bare[0].length >= line.length - 14 && !fromEmail(bare[0])) return bare[0].replace(/[.,;]+$/, '').toLowerCase();
  }
  return '';
};

// ---------- phone numbers ----------
const COUNTRY_CODES = [
  ['971', 'United Arab Emirates'], ['977', 'Nepal'], ['975', 'Bhutan'], ['974', 'Qatar'], ['973', 'Bahrain'], ['968', 'Oman'], ['966', 'Saudi Arabia'], ['965', 'Kuwait'],
  ['960', 'Maldives'], ['94', 'Sri Lanka'], ['91', 'India'], ['92', 'Pakistan'], ['93', 'Afghanistan'], ['95', 'Myanmar'], ['98', 'Iran'],
  ['86', 'China'], ['84', 'Vietnam'], ['82', 'South Korea'], ['81', 'Japan'], ['66', 'Thailand'], ['65', 'Singapore'], ['64', 'New Zealand'], ['63', 'Philippines'],
  ['62', 'Indonesia'], ['61', 'Australia'], ['60', 'Malaysia'], ['55', 'Brazil'], ['49', 'Germany'], ['48', 'Poland'], ['47', 'Norway'], ['46', 'Sweden'],
  ['45', 'Denmark'], ['44', 'United Kingdom'], ['43', 'Austria'], ['41', 'Switzerland'], ['40', 'Romania'], ['39', 'Italy'], ['36', 'Hungary'], ['34', 'Spain'],
  ['33', 'France'], ['32', 'Belgium'], ['31', 'Netherlands'], ['30', 'Greece'], ['27', 'South Africa'], ['20', 'Egypt'], ['7', 'Russia'], ['1', 'USA']
];
const COUNTRY_OF_CC = Object.fromEntries(COUNTRY_CODES);

const groupDigits = (d, sizes) => {
  const parts = [];
  let i = 0;
  for (const s of sizes) { if (i >= d.length) break; parts.push(d.slice(i, i + s)); i += s; }
  if (i < d.length) parts.push(d.slice(i));
  return parts.join(' ');
};

/** One phone number described: how it should read, what kind it is and (when it has one) its country code. */
// the metro area codes with a 2-digit STD (0 + 11, 20, 22, 33, 40, 44, 79, 80): Delhi, Pune, Mumbai, Kolkata, Hyderabad, Chennai, Ahmedabad, Bangalore
const METRO_STD = /^0(?:11|20|22|33|40|44|79|80)\d{8}$/;
const describeNumber = (digits, hadPlus, hint = '') => {
  let d = digits;
  if (!hadPlus && d.startsWith('00') && d.length >= 11) { d = d.slice(2); hadPlus = true; }
  // Indian numbers, with or without the country code / trunk 0
  if (!hadPlus) {
    if (/^[6-9]\d{9}$/.test(d)) return { number: `+91 ${groupDigits(d, [5, 5])}`, kind: 'mobile', cc: '91' };
    if (/^[6-9]\d{9}\d$/.test(d) && !/^0/.test(d)) return { number: `+91 ${groupDigits(d.slice(0, 10), [5, 5])}`, kind: 'mobile', cc: '91' }; // one stray digit after a mobile number
    if (/^0[6-9]\d{9}$/.test(d) && !(METRO_STD.test(d) && hint !== 'mobile')) return { number: `+91 ${groupDigits(d.slice(1), [5, 5])}`, kind: 'mobile', cc: '91' };
    if (/^91[6-9]\d{9}$/.test(d)) return { number: `+91 ${groupDigits(d.slice(2), [5, 5])}`, kind: 'mobile', cc: '91' };
    if (/^1800\d{6,7}$|^1860\d{6,7}$/.test(d)) return { number: `${d.slice(0, 4)} ${groupDigits(d.slice(4), [3, 4])}`, kind: 'tollfree', cc: '91' };
    if (/^0\d{9,10}$/.test(d)) { // landline with its STD code: 0265 2345678, 022 24567890
      const std = METRO_STD.test(d) ? d.slice(0, 3) : d.slice(0, 4);
      return { number: `${std} ${d.slice(std.length)}`, kind: 'landline', cc: '91' };
    }
    if (/^\d{7,8}$/.test(d)) return { number: d, kind: 'landline', cc: '' };
    return null;
  }
  // international: find the country code
  const cc = COUNTRY_CODES.map(([c]) => c).sort((a, b) => b.length - a.length).find((c) => d.startsWith(c));
  if (!cc) return d.length >= 10 && d.length <= 15 ? { number: `+${d}`, kind: 'international', cc: '' } : null;
  let rest = d.slice(cc.length);
  if (rest.length < 6 || rest.length > 12) return null;
  if (cc === '91') {
    // OCR often adds a stray digit after a number (a "/" or "," read as 7 or 1): a valid mobile followed by one extra digit is that mobile
    if (rest.length === 11 && /^[6-9]\d{9}\d$/.test(rest)) rest = rest.slice(0, 10);
    if (/^[6-9]\d{9}$/.test(rest)) return { number: `+91 ${groupDigits(rest, [5, 5])}`, kind: 'mobile', cc };
    if (rest.length < 9 || rest.length > 11) return null; // an Indian number cut short by the OCR is not worth keeping
    return { number: `+91 ${rest.length === 10 ? `${rest.slice(0, 3)} ${rest.slice(3)}` : rest}`, kind: 'landline', cc };
  }
  const mobileLike = (cc === '971' && /^5\d{8}$/.test(rest)) || (cc === '44' && /^7\d{9}$/.test(rest)) || (cc === '41' && /^7[5-9]\d{7}$/.test(rest)) || (cc === '65' && /^[89]\d{7}$/.test(rest)) || (cc === '977' && /^9\d{9}$/.test(rest)) || (cc === '94' && /^7\d{8}$/.test(rest)) || (cc === '66' && /^[689]\d{8}$/.test(rest)) || (cc === '960' && /^[79]\d{6}$/.test(rest));
  const sizes = cc === '971' ? (rest.startsWith('5') ? [2, 3, 4] : [1, 3, 4])
    : cc === '41' ? [2, 3, 2, 2]
      : cc === '44' ? (/^(?:20|23|24|28|29)/.test(rest) ? [2, 4, 4] : [4, 6])
        : rest.length === 8 ? [4, 4] : rest.length === 7 ? [3, 4] : rest.length === 9 ? [3, 3, 3] : [3, 3, 4];
  return { number: `+${cc} ${groupDigits(rest, sizes)}`, kind: mobileLike ? 'mobile' : 'international', cc };
};

const FAX_RE = /\b(?:fax|f)\s*[:.\-]/i;
const PHONE_SPAN_RE = /(?:\+|00)?\s*\(?\d[\d\s().\-]{5,}\d/g;

/** Splits a line at "/", ",", ";", "or" and "&" between numbers, but not inside one ("022/2456789"). */
const splitPieces = (line) => {
  const rough = line.split(/\s+(?:\/|or|&)\s+|[,;]|\s{3,}/i);
  const out = [];
  for (const piece of rough) {
    if (/^\s*\/|\/\s*$/.test(piece) || piece.includes('/')) {
      const parts = piece.split('/').map((p) => p.trim()).filter(Boolean);
      let acc = '';
      for (const p of parts) {
        const digits = p.replace(/\D/g, '').length;
        if (acc && (digits >= 6 && acc.replace(/\D/g, '').length >= 6)) { out.push(acc); acc = p; } else acc = acc ? `${acc}/${p}` : p;
      }
      if (acc) out.push(acc);
    } else out.push(piece);
  }
  return out;
};

const kindFromLabel = (before) => {
  const b = before.toLowerCase();
  if (/\b(?:fax)\b|(?:^|\s)f\s*[:.]\s*$/.test(b)) return 'fax';
  if (/whatsapp|\bwa\b/.test(b)) return 'whatsapp';
  if (/\b(?:mob(?:ile)?|cell|cellular)\b|(?:^|\s)m\s*[:.]\s*$/.test(b)) return 'mobile';
  if (/\b(?:tel(?:ephone)?|ph(?:one)?|landline|office|resi(?:dence)?)\b|(?:^|\s)[to]\s*[:.]\s*$/.test(b)) return 'landline';
  return '';
};

const extractPhones = (lines) => {
  const found = [];
  const seen = new Set();
  for (const raw of lines) {
    // take out what is certainly not a phone number: emails, web addresses, dates, pin codes next to a city, GST-like codes
    let line = repairEmails(raw).replace(EMAIL_RE, ' ').replace(WEB_RE, ' ').replace(BARE_DOMAIN_RE, ' ');
    line = line.replace(/\b\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}\b/g, ' ').replace(/\b\d{4}[-/.]\d{1,2}[-/.]\d{1,2}\b/g, ' ');
    if (/\b(?:gst(?:in)?|pan|cin|reg(?:istration)?|licen[cs]e|iata|tin|vat|trn|no\.?\s*of)\b/i.test(line)) line = line.replace(/\b[A-Z0-9]{10,}\b/g, ' ');
    for (const piece of splitPieces(line)) {
      const spans = piece.match(PHONE_SPAN_RE) || [];
      for (const span of spans) {
        const before = piece.slice(0, piece.indexOf(span));
        const labelKind = kindFromLabel(before) || kindFromLabel(raw.slice(0, raw.indexOf(span) > 0 ? raw.indexOf(span) : 0));
        if (labelKind === 'fax') continue;
        const hadPlus = /^\s*(?:\+|00)/.test(span);
        const digits = span.replace(/\D/g, '');
        if (digits.length < 7 || digits.length > 15) continue;
        // a 6-digit pin code, a year, an amount: not a phone
        if (digits.length === 6 || /^(?:19|20)\d{2}$/.test(digits)) continue;
        // a house/street number with a few digits and no label, or digits glued to a long word, is not a phone
        if (digits.length < 10 && !hadPlus && !labelKind) continue;
        const info = describeNumber(digits, hadPlus, labelKind);
        if (!info) continue;
        const key = info.number.replace(/\D/g, '').slice(-9);
        if (seen.has(key)) continue;
        seen.add(key);
        let kind = info.kind;
        if (labelKind === 'whatsapp') kind = kind === 'mobile' ? 'whatsapp' : kind;
        if (kind === 'international' && labelKind === 'landline') kind = 'landline'; // "T: +971 4 123 4567" is an office line
        found.push({ number: info.number, kind, cc: info.cc, line: raw });
      }
    }
  }
  return found;
};

// ---------- residue: a line with its emails, links, numbers and icons taken out ----------
const residueOf = (line) => clean(
  repairEmails(line)
    .replace(EMAIL_RE, ' ')
    .replace(WEB_RE, ' ')
    .replace(BARE_DOMAIN_RE, ' ')
    .replace(/(?:\+|00)?\s*\(?\d[\d\s().\-]{5,}\d/g, ' ')
    .replace(/^\s*(?:e-?mail|email|mob(?:ile)?|cell|tel(?:ephone)?|ph(?:one)?|phone|fax|web(?:site)?|url|whatsapp|address)\s*[:.\-]\s*/i, ' ')
    .replace(/(?:^|\s)[mtewfpo]\s*[:.]\s*(?=\S|$)/gi, ' ')
    .replace(/[©®@=•·*►▪■◆✆✉☎☏✈⌂\u{1F300}-\u{1FAFF}\u2600-\u27BF]+/gu, ' ')
    .replace(/(?:^|\s)[a-z0-9](?=\s|$)/gi, ' ')           // a single stray character left by an icon
    .replace(/^[\s,;:/\-–]+|[\s,;:/\-–]+$/g, '')
);

// ---------- company ----------
const REAL_SUFFIX = new Set(['AG', 'LLC', 'LLP', 'INC', 'LTD', 'PVT', 'PLC', 'FZE', 'FZC', 'DMC', 'USA', 'UAE', 'GMBH', 'SA', 'CO', 'PTE', 'PTY', 'LLC.', 'KG', 'BV', 'NV', 'SRL', 'SPA']);
const isLabelOnly = (s) => LABEL_ONLY_RE.test(s);

const scoreCompany = (text, index, labelled) => {
  const t = clean(text);
  if (t.length < 3 || t.length > 70) return -99;
  if (isLabelOnly(t)) return -99;
  if (/\d{5,}/.test(t)) return -99;
  const words = t.split(' ');
  if (words.length > 9) return -99;
  let score = 0;
  if (labelled) score += 9;
  if (LEGAL_RE.test(t)) score += 10;
  if (BUSINESS_RE.test(t)) score += 6;
  if (DESIGNATION_RE.test(t) && !LEGAL_RE.test(t)) score -= 8;
  if (ADDRESS_RE.test(t) && !LEGAL_RE.test(t)) score -= 4;
  if (/[a-z]/.test(t) && t === t.toUpperCase()) score += 1;           // ALL CAPS reads like a letterhead
  if (index === 0) score += 3; else if (index === 1) score += 1;
  // a tagline: a sentence with small joining words ("Domestic & International Tour Operators", "Travel with the Trust")
  if (words.length >= 4 && /\b(?:with|the|for|your|our|best|we|you|and)\b/i.test(t) && !LEGAL_RE.test(t)) score -= 3;
  return score;
};

const extractCompany = (lines, residues, emails, website) => {
  let best = { score: 3, text: '' };
  residues.forEach((res, i) => {
    const raw = lines[i];
    const labelled = COMPANY_LABEL_RE.test(raw);
    let text = labelled ? clean(raw.replace(COMPANY_LABEL_RE, '')) : res;
    text = text.replace(/\s+[.,;:]+$/, '');
    if (labelled) text = residueOf(text) || text;
    const score = scoreCompany(text, i, labelled);
    if (score > best.score) best = { score, text, index: i };
  });
  if (best.text) {
    // "TRAVELS PVT LTD" on its own line under a one-word brand line: they are one name
    const words = best.text.split(' ');
    const idx = best.index;
    if (idx > 0 && words.length <= 3 && !COMPANY_LABEL_RE.test(lines[idx]) && !LEGAL_RE.test(residues[idx - 1] || '')) {
      const prev = residues[idx - 1] || '';
      const pw = prev.split(' ').filter(Boolean);
      const prevIsBrand = pw.length >= 1 && pw.length <= 3 && /^[A-Za-z][A-Za-z'&.-]+$/.test(pw.join('')) && !DESIGNATION_RE.test(prev) && !isLabelOnly(prev) && /^[A-Z]/.test(prev) && (prev === prev.toUpperCase()) === (best.text === best.text.toUpperCase()) && scoreCompany(prev, idx - 1, false) < 4;
      if (prevIsBrand && /^(?:pvt|private|ltd|limited|llp|travels?|tours?|holidays?|resorts?|hotels?|services|solutions|enterprises|inc|llc|co)\b/i.test(best.text)) best.text = `${prev} ${best.text}`;
    }
    // letters the OCR leaves after the name ("Travel Co. RS", from an icon beside it) - but never a real suffix (PVT LTD, LLP, AG)
    const tokens = clean(best.text).split(' ');
    const last = tokens[tokens.length - 1];
    const prev = tokens[tokens.length - 2] || '';
    const tidy = tokens.length >= 3 && /^[A-Z]{1,3}$/.test(last) && !REAL_SUFFIX.has(last) && /^(?:co\.?|ltd\.?|limited|pvt\.?|inc\.?|llp|llc|travels?|tours?|holidays?|agency)$/i.test(prev)
      ? tokens.slice(0, -1).join(' ')
      : tokens.join(' ');
    return { company: tidy, guessed: false };
  }
  // no line says it: read it from the email / website domain (not a free mail provider) and say so
  const domains = [...emails.map((e) => e.split('@')[1]), website.replace(/^www\./, '').split('/')[0]].filter(Boolean);
  for (const dom of domains) {
    const label = dom.split('.')[0];
    if (!label || FREE_MAIL.test(label) || label.length < 3) continue;
    const kw = (label.match(/(travels?|tours?|tourism|holidays?|vacations?|voyages?|journeys?|resorts?|hotels?|expeditions?|adventures?|aviation|enterprises|solutions|services|technologies|group|international)$/i) || [])[1];
    const brand = kw && label.length - kw.length >= 3 ? `${titleCase(label.slice(0, label.length - kw.length))} ${titleCase(kw)}` : titleCase(label);
    return { company: brand, guessed: true };
  }
  return { company: '', guessed: false };
};

// ---------- person ----------
const OCR_NAME_FIX = (words) => words.map((w, i) => (i > 0 && /^l[a-z]{2,}$/.test(w) ? `I${w.slice(1)}` : w));

const looksLikeName = (text) => {
  const t = clean(text.replace(HONORIFIC_RE, ''));
  if (t.length < 3 || t.length > 40) return false;
  if (/[\d@/\\_#]/.test(t)) return false;
  const words = t.split(' ');
  if (words.length < 2 || words.length > 4) return false;
  if (LEGAL_RE.test(t) || BUSINESS_RE.test(t) || DESIGNATION_RE.test(t) || ADDRESS_RE.test(t)) return false;
  if (/\b(?:and|of|for|the|with|in|at|to|by|from|your|our)\b/i.test(t)) return false;
  const fixed = OCR_NAME_FIX(words);
  return fixed.every((w) => /^(?:[A-Z][A-Za-z'.-]*|[A-Z]\.)$/.test(w) || /^[A-Z]{2,}$/.test(w));
};

const extractPerson = (lines, residues, companyLineIndex) => {
  // 1. said outright
  for (let i = 0; i < lines.length; i++) {
    if (NAME_LABEL_RE.test(lines[i])) {
      const v = clean(residueOf(lines[i].replace(NAME_LABEL_RE, '')).replace(HONORIFIC_RE, ''));
      if (v && /[A-Za-z]{2}/.test(v) && !/\d/.test(v)) return { name: titleCaseIfShouting(OCR_NAME_FIX(v.split(' ')).join(' ')), index: i };
    }
  }
  // 2. an honorific
  for (let i = 0; i < residues.length; i++) {
    if (HONORIFIC_RE.test(residues[i]) && looksLikeName(residues[i])) return { name: titleCaseIfShouting(OCR_NAME_FIX(residues[i].replace(HONORIFIC_RE, '').split(' ')).join(' ')), index: i };
  }
  // 3. the best name-shaped line: next to a job title, or just near the top
  let best = null;
  residues.forEach((res, i) => {
    if (i === companyLineIndex || !looksLikeName(res)) return;
    let score = 4;
    if (DESIGNATION_RE.test(residues[i + 1] || '') || DESIGNATION_RE.test(residues[i - 1] || '')) score += 4;
    if (i === 0) score += 1; else if (i <= 3) score += 2;
    if (res !== res.toUpperCase()) score += 1;
    if (!best || score > best.score) best = { score, text: res, index: i };
  });
  return best ? { name: titleCaseIfShouting(OCR_NAME_FIX(best.text.replace(HONORIFIC_RE, '').split(' ')).join(' ')), index: best.index } : { name: '', index: -1 };
};
const titleCaseIfShouting = (s) => (/[a-z]/.test(s) ? s : titleCase(s));

// Words a job title is made of. A title is kept only as far as it is made of these, so a word the OCR garbled
// ("Director - § Yperabons") is dropped instead of being shown as if it were read correctly.
const TITLE_WORDS = new Set(('director manager ceo cto coo cfo cmo founder cofounder co-founder owner proprietor partner executive head consultant officer president vice vp chairman chairperson managing '
  + 'sales marketing operations operation reservations reservation associate advisor adviser engineer developer coordinator specialist lead supervisor agent representative assistant secretary accountant analyst designer '
  + 'principal general gm senior junior chief deputy regional area business development product finance accounts account hr human resources travel tour tours tourism customer service services support relations '
  + 'admin administration management technology technical it digital online destination destinations ticketing visa visas holiday holidays tele telesales relationship key corporate group international domestic inbound outbound '
  + 'of and the for &').split(' '));

const cleanDesignation = (text) => {
  const tokens = clean(text).split(' ');
  const kept = [];
  for (const tok of tokens) {
    const bare = tok.toLowerCase().replace(/[^a-z&-]/g, '');
    if (/^[-–/,&]+$/.test(tok) || TITLE_WORDS.has(bare)) kept.push(tok); else break;
  }
  while (kept.length && /^[-–/,&]+$|^(?:of|and|the|for)$/i.test(kept[kept.length - 1])) kept.pop();
  const result = kept.join(' ').replace(/\s*,\s*$/, '');
  return DESIGNATION_RE.test(result) ? result : '';
};

const extractDesignation = (residues, nameIndex) => {
  const candidates = [residues[nameIndex + 1], residues[nameIndex - 1], ...residues].filter(Boolean);
  for (const c of candidates) {
    if (c.length <= 50 && DESIGNATION_RE.test(c) && !LEGAL_RE.test(c) && !ADDRESS_RE.test(c)) {
      const title = cleanDesignation(c);
      if (title) return title;
    }
  }
  return '';
};

// ---------- place ----------
const COUNTRIES = [
  'India', 'United Arab Emirates', 'UAE', 'Switzerland', 'Maldives', 'Singapore', 'Sri Lanka', 'Nepal', 'Bhutan', 'Thailand', 'Indonesia', 'Malaysia', 'Vietnam', 'Japan',
  'United Kingdom', 'UK', 'England', 'France', 'Italy', 'Spain', 'Germany', 'Austria', 'Greece', 'Turkey', 'Egypt', 'Kenya', 'South Africa', 'Mauritius', 'Seychelles',
  'Australia', 'New Zealand', 'Iceland', 'Netherlands', 'Portugal', 'Qatar', 'Oman', 'Saudi Arabia', 'USA', 'United States', 'Canada'
];
const CITIES = [
  'Mumbai', 'Delhi', 'New Delhi', 'Bangalore', 'Bengaluru', 'Chennai', 'Kolkata', 'Hyderabad', 'Pune', 'Ahmedabad', 'Surat', 'Vadodara', 'Baroda', 'Rajkot', 'Jaipur', 'Udaipur', 'Jodhpur',
  'Lucknow', 'Kanpur', 'Nagpur', 'Indore', 'Bhopal', 'Patna', 'Kochi', 'Cochin', 'Thiruvananthapuram', 'Kozhikode', 'Mysore', 'Mysuru', 'Coimbatore', 'Madurai', 'Goa', 'Panaji', 'Margao',
  'Chandigarh', 'Amritsar', 'Shimla', 'Manali', 'Dehradun', 'Rishikesh', 'Srinagar', 'Leh', 'Guwahati', 'Gangtok', 'Darjeeling', 'Bhubaneswar', 'Visakhapatnam', 'Vijayawada', 'Nashik', 'Thane', 'Navi Mumbai', 'Gurgaon', 'Gurugram', 'Noida',
  'Dubai', 'Abu Dhabi', 'Sharjah', 'Doha', 'Muscat', 'Zurich', 'Geneva', 'Lucerne', 'Interlaken', 'Singapore', 'Male', 'Colombo', 'Kathmandu', 'Bangkok', 'Phuket', 'Bali', 'Kuala Lumpur', 'Hanoi', 'Tokyo', 'London', 'Paris', 'Rome', 'Milan', 'Madrid', 'Barcelona', 'Berlin', 'Vienna', 'Athens', 'Istanbul', 'Cairo', 'Nairobi', 'Sydney', 'Melbourne', 'Auckland'
];

const wordRe = (w) => new RegExp(`(?:^|[^A-Za-z])${w.replace(/\s+/g, '\\s+')}(?![A-Za-z])`, 'i');

const extractPlace = (lines, residues, phones) => {
  const addrIdx = [];
  residues.forEach((res, i) => {
    const raw = lines[i];
    if (!res || EMAIL_RE.test(repairEmails(raw))) { EMAIL_RE.lastIndex = 0; if (!res) return; }
    EMAIL_RE.lastIndex = 0;
    if (/\b\d{6}\b/.test(res) || /\b\d{4,5}\s+[A-Z][a-z]+/.test(res) || (ADDRESS_RE.test(res) && /,/.test(res)) || (ADDRESS_RE.test(res) && /\d/.test(res))) addrIdx.push(i);
  });
  const addrLines = addrIdx.map((i) => residues[i]);
  const address = clean(addrLines.join(', ')).replace(/,\s*,/g, ',');
  const pin = (address.match(/\b\d{6}\b/) || address.match(/\b\d{4,5}\b(?=\s+[A-Z][a-z])/) || [''])[0];
  const scope = addrLines.length ? addrLines.join(' ') : residues.join(' ');
  const whole = residues.join(' ');

  let country = '';
  for (const c of COUNTRIES) if (wordRe(c).test(scope)) { country = c; break; }
  if (!country) for (const c of COUNTRIES) if (wordRe(c).test(whole)) { country = c; break; }
  country = ({ UAE: 'United Arab Emirates', UK: 'United Kingdom', England: 'United Kingdom', USA: 'USA', 'United States': 'USA' })[country] || country;
  if (!country) {
    const cc = (phones.find((p) => p.cc) || {}).cc;
    country = cc ? (COUNTRY_OF_CC[cc] || '') : '';
  }
  if (!country && /\b\d{6}\b/.test(address)) country = 'India';

  let city = '';
  for (const c of CITIES) if (wordRe(c).test(scope)) { city = c; break; }
  if (!city) {
    const m = address.match(/([A-Z][A-Za-z]+(?:\s[A-Z][A-Za-z]+)?)[\s,-]+\d{6}\b/) || address.match(/\b\d{4,5}\s+([A-Z][a-z]+(?:\s[A-Z][a-z]+)?)/);
    if (m) city = m[1];
  }
  if (!city) for (const c of CITIES) if (wordRe(c).test(whole)) { city = c; break; }
  city = ({ Baroda: 'Vadodara', Cochin: 'Kochi', Bengaluru: 'Bangalore' })[city] || city;
  return { address, pincode: pin, city, country };
};

// ---------- the whole card ----------
/**
 * @param {string} rawText the text read from the image
 * @returns {{ name, designation, company, emails: string[], phones: {number, kind}[], website, address, pincode, city, country, guessed: string[], missing: string[] }}
 */
export const parseCardText = (rawText) => {
  const lines = normalise(rawText);
  const emails = extractEmails(lines);
  const website = extractWebsite(lines, emails);
  const phoneHits = extractPhones(lines);
  const residues = lines.map(residueOf);

  const { company, guessed: companyGuessed } = extractCompany(lines, residues, emails, website);
  const companyIndex = company && !companyGuessed ? residues.findIndex((r) => r && (r === company || company.endsWith(r) || r.endsWith(company))) : -1;
  const person = extractPerson(lines, residues, companyIndex);
  const designation = person.name ? extractDesignation(residues, person.index) : '';
  const place = extractPlace(lines, residues, phoneHits);

  // the primary email: one that carries the person's name, then one that is not info@/sales@, then the first
  const nameBits = person.name.toLowerCase().split(/\s+/).filter((p) => p.length >= 3);
  const primaryEmail = emails.find((e) => nameBits.some((b) => e.split('@')[0].includes(b)))
    || emails.find((e) => !GENERIC_LOCALS.test(e.split('@')[0]))
    || emails[0] || '';
  const orderedEmails = primaryEmail ? [primaryEmail, ...emails.filter((e) => e !== primaryEmail)] : [];

  const phones = phoneHits.map(({ number, kind }) => ({ number, kind }));
  const primaryPhone = phones.find((p) => p.kind === 'mobile' || p.kind === 'whatsapp') || phones.find((p) => p.kind === 'international') || phones[0] || null;
  const orderedPhones = primaryPhone ? [primaryPhone, ...phones.filter((p) => p !== primaryPhone)] : [];

  const guessed = companyGuessed && company ? ['company'] : [];
  const result = {
    name: person.name, designation, company, emails: orderedEmails, phones: orderedPhones, website,
    address: place.address, pincode: place.pincode, city: place.city, country: place.country, guessed
  };
  result.missing = [
    !result.name && 'name', !result.company && 'company', !result.emails.length && 'email', !result.phones.length && 'phone'
  ].filter(Boolean);
  return result;
};

/** How much a reading found: used to choose between two readings of the same image, and to decide whether a second try is worth it. */
export const completeness = (p) => (p.emails.length ? 5 : 0) + (p.phones.length ? 5 : 0) + (p.company && !p.guessed.includes('company') ? 3 : 0) + (p.name ? 3 : 0) + Math.min(p.emails.length - 1, 2) + Math.min(p.phones.length - 1, 2);

/** When two readings give different company names, the one that agrees with the email / website domain is the better read
 * ("Himalayan Holidays Pvt. Ltd." for @himalayanholidays.in, not "an Holidays Pvt. Ltd"); otherwise the more complete one. */
const chooseCompany = (a, b, emails) => {
  const real = [a, b].filter((p) => p.company && !p.guessed.includes('company')).map((p) => p.company);
  if (real.length === 0) return a.company || b.company;
  if (real.length === 1 || real[0] === real[1]) return real[0];
  const alnum = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const domains = [...emails.map((e) => e.split('@')[1].split('.')[0]), (a.website || b.website || '').replace(/^www\./, '').split('.')[0]].filter(Boolean).map(alnum);
  const score = (c) => {
    const n = alnum(c);
    const stem = n.replace(/(pvtltd|privatelimited|ltd|limited|llp|llc|inc|co|ag)$/, '');
    return (domains.some((d) => stem && (d.includes(stem) || stem.includes(d))) ? 10 : 0) + (LEGAL_RE.test(c) ? 1 : 0) + Math.min(c.length, 60) / 100;
  };
  return real.sort((x, y) => score(y) - score(x))[0];
};

/** Two readings of one image: every email and number from both, the rest from whichever is more complete. */
export const mergeParsed = (a, b) => {
  const [first, second] = completeness(a) >= completeness(b) ? [a, b] : [b, a];
  const emails = [...first.emails, ...second.emails.filter((e) => !first.emails.includes(e))];
  const seen = new Set(first.phones.map((p) => p.number.replace(/\D/g, '').slice(-9)));
  const phones = [...first.phones, ...second.phones.filter((p) => !seen.has(p.number.replace(/\D/g, '').slice(-9)))];
  const pick = (k) => first[k] || second[k];
  const merged = {
    name: pick('name'), designation: pick('designation'), company: chooseCompany(first, second, emails),
    emails, phones, website: pick('website'), address: pick('address'), pincode: pick('pincode'), city: pick('city'), country: pick('country'), guessed: first.guessed
  };
  merged.guessed = merged.company && merged.company === first.company ? first.guessed : merged.company === second.company ? second.guessed : [];
  merged.missing = [!merged.name && 'name', !merged.company && 'company', !merged.emails.length && 'email', !merged.phones.length && 'phone'].filter(Boolean);
  return merged;
};

export default parseCardText;
