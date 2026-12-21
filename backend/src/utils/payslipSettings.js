// What an Admin can edit about payslips (HR Settings): the letterhead printed on every payslip, whether payslips are
// made and emailed automatically, and a default salary structure for people who do not have a payslip yet. Also the
// one place amounts are checked, so a typo such as a phone number pasted into "PF" can never become a payslip.

export const MAX_AMOUNT = 10_000_000; // Rs 1 crore per line, per month: far above any real salary line, far below a pasted number

export const DEFAULT_COMPANY = {
  name: '7HEAVEN TOURISM',
  tagline: 'Travel with the Trust',
  address: '405 (FOF) Kanha Capital, Above IDFC bank, Opp Express Tower Hotel, Alkapuri 390007, Vadodara',
  phone: '+91 7862829178',
  email: 'sales@7heaventourism.in',
  website: 'www.7heaventourism.in'
};
export const DEFAULT_FOOTER = 'This is a system-generated payslip and does not require a signature.';

import { DEFAULT_COMPONENTS, KINDS, totalsFromLines } from './payslipLines.js';

export const MAX_LINES = { earning: 20, deduction: 20, employer: 10 };
const KIND_WORD = { earning: 'earning', deduction: 'deduction', employer: 'employer contribution' };

export const EARNING_KEYS = ['basicDA', 'hra', 'cca', 'otherAllowances'];
export const CONTRIBUTION_KEYS = ['pfEmployee', 'pfEmployer', 'esi'];
export const DEDUCTION_KEYS = ['professionalTax', 'incomeTax', 'otherDeductions'];

const text = (value, max) => String(value ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);

/** One amount: a non-negative number up to MAX_AMOUNT, rounded to paise. Anything else is an error in plain words. */
export const cleanAmount = (value, label) => {
  if (value === undefined || value === null || value === '') return { value: 0 };
  const n = Number(value);
  if (!Number.isFinite(n)) return { error: `${label} must be a number.` };
  if (n < 0) return { error: `${label} cannot be negative.` };
  if (n > MAX_AMOUNT) return { error: `${label} is too large (the most allowed is Rs ${MAX_AMOUNT.toLocaleString('en-IN')}). Please check the figure.` };
  return { value: Math.round(n * 100) / 100 };
};

const GROUPS = [
  ['earnings', EARNING_KEYS, { basicDA: 'Basic + DA', hra: 'HRA', cca: 'CCA', otherAllowances: 'Other allowances' }],
  ['contributions', CONTRIBUTION_KEYS, { pfEmployee: 'PF (employee)', pfEmployer: 'PF (employer)', esi: 'ESI' }],
  ['deductions', DEDUCTION_KEYS, { professionalTax: 'Professional tax', incomeTax: 'Income tax', otherDeductions: 'Other deductions' }]
];

/** A whole salary structure ({ earnings, contributions, deductions }), every line checked. Deductions may not exceed earnings. */
export const cleanStructure = (input = {}) => {
  const out = {};
  for (const [group, keys, labels] of GROUPS) {
    out[group] = {};
    for (const key of keys) {
      const r = cleanAmount(input?.[group]?.[key], labels[key]);
      if (r.error) return { error: r.error };
      out[group][key] = r.value;
    }
  }
  const gross = EARNING_KEYS.reduce((t, k) => t + out.earnings[k], 0);
  const taken = out.contributions.pfEmployee + DEDUCTION_KEYS.reduce((t, k) => t + out.deductions[k], 0);
  if (taken > gross) return { error: `The deductions (Rs ${taken.toLocaleString('en-IN')}) are more than the earnings (Rs ${gross.toLocaleString('en-IN')}). Please check the figures.` };
  return { value: out };
};

const slug = (label) => String(label).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 30);
const uniqueKey = (wanted, taken) => {
  let key = wanted;
  for (let i = 2; taken.has(key); i++) key = `${wanted.slice(0, 36)}_${i}`;
  taken.add(key);
  return key;
};

/** One line's name, kind and key, checked and cleaned (shared by the settings list and a payslip's own lines). */
const cleanItem = (raw, taken, label) => {
  const name = text(raw?.label, 40);
  if (!name) return { error: `Every ${label} needs a name.` };
  if (!KINDS.includes(raw?.kind)) return { error: `"${name}" must be an earning, a deduction or an employer contribution.` };
  const wanted = /^[A-Za-z0-9_]{1,40}$/.test(String(raw?.key || '')) ? String(raw.key) : `c_${slug(name) || 'line'}`;
  return { value: { key: uniqueKey(wanted, taken), label: name, kind: raw.kind } };
};

const checkCounts = (items) => {
  for (const kind of KINDS) {
    const n = items.filter((i) => i.kind === kind).length;
    if (n > MAX_LINES[kind]) return `A payslip can have at most ${MAX_LINES[kind]} ${KIND_WORD[kind]} lines (there are ${n}).`;
  }
  const names = new Set();
  for (const i of items) {
    const k = `${i.kind}:${i.label.toLowerCase()}`;
    if (names.has(k)) return `There are two ${KIND_WORD[i.kind]} lines named "${i.label}". Give each its own name.`;
    names.add(k);
  }
  return '';
};

/** The company's list of payslip lines (HR Settings): names, kinds and default amounts. At least one earning is needed. */
export const cleanComponents = (input) => {
  if (!Array.isArray(input)) return { error: 'The payslip lines were not understood.' };
  if (input.length > 50) return { error: 'There are too many payslip lines.' };
  const taken = new Set();
  const out = [];
  for (const raw of input) {
    const item = cleanItem(raw, taken, 'payslip line');
    if (item.error) return item;
    const amount = cleanAmount(raw?.defaultAmount, item.value.label);
    if (amount.error) return { error: amount.error };
    out.push({ ...item.value, defaultAmount: amount.value });
  }
  if (!out.some((c) => c.kind === 'earning')) return { error: 'A payslip needs at least one earning line (for example Basic).' };
  const problem = checkCounts(out);
  if (problem) return { error: problem };
  return { value: out };
};

/** The lines of ONE payslip, as typed (name, kind, amount). Totals are worked out here from the lines, never trusted. */
export const cleanLines = (input) => {
  if (!Array.isArray(input) || input.length === 0) return { error: 'A payslip needs at least one line.' };
  if (input.length > 50) return { error: 'There are too many lines on this payslip.' };
  const taken = new Set();
  const lines = [];
  for (const raw of input) {
    const item = cleanItem(raw, taken, 'line');
    if (item.error) return item;
    const amount = cleanAmount(raw?.amount, item.value.label);
    if (amount.error) return { error: amount.error };
    lines.push({ ...item.value, amount: amount.value });
  }
  const problem = checkCounts(lines);
  if (problem) return { error: problem };
  const totals = totalsFromLines(lines);
  const takenTotal = lines.filter((l) => l.kind === 'deduction').reduce((t, l) => t + l.amount, 0);
  const gross = lines.filter((l) => l.kind === 'earning').reduce((t, l) => t + l.amount, 0);
  if (takenTotal > gross) return { error: `The deductions (Rs ${takenTotal.toLocaleString('en-IN')}) are more than the earnings (Rs ${gross.toLocaleString('en-IN')}). Please check the figures.` };
  return { value: { lines, ...totals } };
};

/** The payslip part of the HR settings as typed by an Admin -> what is stored, or a plain-words error. */
export const cleanPayslipSettings = (input) => {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) return { error: 'Payslip settings were not understood.' };
  const out = {};
  if (input.company !== undefined) {
    const c = input.company || {};
    const company = {
      name: text(c.name, 80), tagline: text(c.tagline, 120), address: text(c.address, 300),
      phone: text(c.phone, 40), email: text(c.email, 120), website: text(c.website, 120)
    };
    if (!company.name) return { error: 'The company name on the payslip cannot be empty.' };
    if (company.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(company.email)) return { error: 'The company email on the payslip does not look like an email address.' };
    out.company = company;
  }
  if (input.footerNote !== undefined) out.footerNote = text(input.footerNote, 200);
  if (input.autoGenerate !== undefined) out.autoGenerate = Boolean(input.autoGenerate);
  if (input.autoEmail !== undefined) out.autoEmail = Boolean(input.autoEmail);
  if (input.components !== undefined) {
    const c = cleanComponents(input.components);
    if (c.error) return { error: c.error };
    out.components = c.value;
    // The default amounts must make a sensible payslip too (deductions not above earnings).
    const check = cleanLines(c.value.map((x) => ({ ...x, amount: x.defaultAmount })));
    if (check.error) return { error: check.error };
  }
  if (input.defaultStructure !== undefined) {
    const d = input.defaultStructure || {};
    if (d.earnings === undefined && d.contributions === undefined && d.deductions === undefined) {
      out.defaultStructure = { enabled: Boolean(d.enabled) }; // only the switch (the amounts now live on the lines)
    } else {
      const s = cleanStructure(d);
      if (s.error) return { error: s.error };
      out.defaultStructure = { enabled: Boolean(d.enabled), ...s.value };
    }
  }
  return { value: out };
};
