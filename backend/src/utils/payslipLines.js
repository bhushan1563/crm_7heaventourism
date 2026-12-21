// A payslip is a list of named LINES, each an earning, a deduction or an employer contribution (information only, not taken
// from the employee's pay). The company decides which lines exist (HR Settings) and an Admin can add or drop a line on any one
// payslip. Payslips made before this existed stored fixed fields (earnings / contributions / deductions); linesFromLegacy turns
// those into lines, so old payslips look and add up exactly as they did.

export const KINDS = ['earning', 'deduction', 'employer'];

/** The lines every company starts with (the fixed fields that used to exist), in display order. */
export const DEFAULT_COMPONENTS = [
  { key: 'basicDA', label: 'Basic + DA', kind: 'earning' },
  { key: 'hra', label: 'HRA', kind: 'earning' },
  { key: 'cca', label: 'CCA', kind: 'earning' },
  { key: 'otherAllowances', label: 'Other allowances', kind: 'earning' },
  { key: 'pfEmployee', label: 'PF (employee)', kind: 'deduction' },
  { key: 'professionalTax', label: 'Professional tax', kind: 'deduction' },
  { key: 'incomeTax', label: 'Income tax', kind: 'deduction' },
  { key: 'otherDeductions', label: 'Other deductions', kind: 'deduction' },
  { key: 'pfEmployer', label: 'PF (employer)', kind: 'employer' },
  { key: 'esi', label: 'ESI', kind: 'employer' }
];

// Where each default line lived in the old fixed layout.
const LEGACY_HOME = {
  basicDA: 'earnings', hra: 'earnings', cca: 'earnings', otherAllowances: 'earnings',
  pfEmployee: 'contributions', pfEmployer: 'contributions', esi: 'contributions',
  professionalTax: 'deductions', incomeTax: 'deductions', otherDeductions: 'deductions'
};

const num = (v) => Number(v) || 0;

/** Old fixed fields -> lines (all ten default lines, so an old payslip reads exactly as it did). */
export const linesFromLegacy = ({ earnings = {}, contributions = {}, deductions = {} } = {}) => {
  const maps = { earnings, contributions, deductions };
  return DEFAULT_COMPONENTS.map((c) => ({ key: c.key, label: c.label, kind: c.kind, amount: num(maps[LEGACY_HOME[c.key]]?.[c.key]) }));
};

/** Lines -> the old fixed fields (for the default lines only; custom lines live in `lines`). Keeps older code and exports working. */
export const legacyFromLines = (lines = []) => {
  const out = { earnings: {}, contributions: {}, deductions: {} };
  for (const c of DEFAULT_COMPONENTS) out[LEGACY_HOME[c.key]][c.key] = 0;
  for (const l of lines) if (LEGACY_HOME[l.key] && DEFAULT_COMPONENTS.find((c) => c.key === l.key)?.kind === l.kind) out[LEGACY_HOME[l.key]][l.key] = num(l.amount);
  return out;
};

const sumKind = (lines, kind) => lines.filter((l) => l.kind === kind).reduce((t, l) => t + num(l.amount), 0);

/** Gross = all earnings; deductions = all deduction lines; net = gross - deductions (never below zero). Employer lines are not deducted. */
export const totalsFromLines = (lines = []) => {
  const grossEarnings = Math.round(sumKind(lines, 'earning') * 100) / 100;
  const totalDeductions = Math.round(sumKind(lines, 'deduction') * 100) / 100;
  return { grossEarnings, totalDeductions, netPayable: Math.max(0, Math.round((grossEarnings - totalDeductions) * 100) / 100) };
};

/** The lines of a stored payslip: its own, or - for one made before lines existed - converted from the old fixed fields. */
export const linesOfPayslip = (slip) => (Array.isArray(slip?.lines) && slip.lines.length ? slip.lines.map((l) => ({ key: l.key, label: l.label, kind: l.kind, amount: num(l.amount) })) : linesFromLegacy(slip || {}));
