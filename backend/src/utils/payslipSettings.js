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
  if (input.defaultStructure !== undefined) {
    const d = input.defaultStructure || {};
    const s = cleanStructure(d);
    if (s.error) return { error: s.error };
    out.defaultStructure = { enabled: Boolean(d.enabled), ...s.value };
  }
  return { value: out };
};
