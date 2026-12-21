import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, FileText, Plus, Save, Trash2 } from 'lucide-react';
import { useToast } from '../../../context/ToastContext';
import { useAuth } from '../../../context/AuthContext';
import hrService from '../../../services/hrService';
import { getErrorMessage } from '../../../services/api';
import { amountInWords } from '../../../utils/numberWords';
import { DEFAULT_COMPONENTS, totalsFromLines } from '../../../utils/payslipLines';
import PayslipViewer from './PayslipViewer';
import { DEFAULT_COMPANY, DEFAULT_FOOTER } from './PayslipDocument';
import '../../../pages/itineraries.css';
import '../hrShell.css';

const COMPANY_FIELDS = [['name', 'Company name'], ['tagline', 'Tagline'], ['address', 'Address'], ['phone', 'Phone'], ['email', 'Email'], ['website', 'Website']];
const MAX = 10000000;
const GROUPS = [
  { kind: 'earning', title: 'Earnings', add: 'Add an earning', noun: 'earning', hint: 'Money added to the pay: basic, allowances, bonus, overtime...' },
  { kind: 'deduction', title: 'Deductions', add: 'Add a deduction', noun: 'deduction', hint: 'Money taken from the pay: PF, tax, loan recovery...' },
  { kind: 'employer', title: 'PF & employer contributions', add: 'Add an employer contribution', noun: 'employer contribution', hint: 'Paid by the company on top (not taken from the pay) and shown for information: employer PF, ESI, gratuity...' }
];
// One-click starting points for the PF box (the name is still editable afterwards).
const QUICK_EMPLOYER = ['PF (employer)', 'ESI (employer)', 'Gratuity'];
const MAX_PER_KIND = { earning: 20, deduction: 20, employer: 10 };
const num = (v) => Number(v) || 0;

// Illustrative amounts for the preview when no default amounts have been typed yet.
const SAMPLE = { earning: [28000, 11200, 2500, 3300, 1500, 1000], deduction: [3360, 200, 1500, 500, 300], employer: [3360, 1500, 800] };

/** HR Settings > Payslips: the letterhead, the payslip LINES (add, rename, reorder and remove any earning, deduction or employer
 * contribution), automatic generation, and a live preview of the page as it will print. */
export const PayslipSettingsPanel = () => {
  const { showToast } = useToast();
  const { user } = useAuth();
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await hrService.getHrSettings();
      if (!res.success) { setError(res.message || 'Payslip settings could not be loaded.'); return; }
      const p = res.data.payslip || {};
      const legacy = p.defaultStructure || {};
      // the company's own list, or - until one is saved - the standard ten lines (with any amounts set the old way)
      const stored = Array.isArray(p.components) && p.components.length ? p.components : null;
      const fromLegacy = (c) => {
        const home = { basicDA: 'earnings', hra: 'earnings', cca: 'earnings', otherAllowances: 'earnings', pfEmployee: 'contributions', pfEmployer: 'contributions', esi: 'contributions', professionalTax: 'deductions', incomeTax: 'deductions', otherDeductions: 'deductions' }[c.key];
        return legacy[home]?.[c.key] || 0;
      };
      const components = (stored || DEFAULT_COMPONENTS.map((c) => ({ ...c, defaultAmount: fromLegacy(c) }))).map((c) => ({ key: c.key, label: c.label, kind: c.kind, defaultAmount: c.defaultAmount ? String(c.defaultAmount) : '' }));
      setForm({
        company: { ...DEFAULT_COMPANY, ...(p.company || {}) },
        footerNote: p.footerNote ?? DEFAULT_FOOTER,
        autoGenerate: p.autoGenerate !== false,
        autoEmail: p.autoEmail !== false,
        defaultsEnabled: Boolean(legacy.enabled),
        components,
        drawDay: res.data.payslipDrawDay || 5
      });
    } catch (err) {
      setError(getErrorMessage(err, 'Payslip settings could not be loaded.'));
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const setCompany = (key, value) => setForm((f) => ({ ...f, company: { ...f.company, [key]: value } }));
  const patchLine = (index, patch) => setForm((f) => ({ ...f, components: f.components.map((c, i) => (i === index ? { ...c, ...patch } : c)) }));
  const addLine = (kind, label = '') => setForm((f) => ({ ...f, components: [...f.components, { key: '', label, kind, defaultAmount: '' }] }));
  const removeLine = (index) => setForm((f) => ({ ...f, components: f.components.filter((_, i) => i !== index) }));
  // move a line up or down among the lines of its own kind
  const moveLine = (index, dir) => setForm((f) => {
    const list = [...f.components];
    const kind = list[index].kind;
    let j = index + dir;
    while (j >= 0 && j < list.length && list[j].kind !== kind) j += dir;
    if (j < 0 || j >= list.length) return f;
    [list[index], list[j]] = [list[j], list[index]];
    return { ...f, components: list };
  });

  // The page as it will print, from the lines typed here (sample amounts where none are typed yet).
  const preview = useMemo(() => {
    if (!form) return null;
    const anyAmount = form.components.some((c) => num(c.defaultAmount) > 0);
    const seen = { earning: 0, deduction: 0, employer: 0 };
    const lines = form.components.map((c, i) => {
      const n = seen[c.kind]++;
      return { key: c.key || `new${i}`, label: c.label.trim() || (c.kind === 'earning' ? 'New earning' : c.kind === 'deduction' ? 'New deduction' : 'New contribution'), kind: c.kind, amount: anyAmount ? num(c.defaultAmount) : SAMPLE[c.kind][n % SAMPLE[c.kind].length] };
    });
    const totals = totalsFromLines(lines);
    const now = new Date();
    return {
      month: now.getMonth() + 1, year: now.getFullYear(), lines, ...totals, netPayableWords: amountInWords(totals.netPayable),
      generatedAt: now.toISOString(), generatedByName: `${user?.firstName || ''} ${user?.lastName || ''}`.trim() || 'HR',
      user: { firstName: 'Asha', lastName: 'Rao', employeeId: 'EMP-4F2A91', role: 'Sales', email: 'asha.rao@example.com', department: { name: 'Operations' } }
    };
  }, [form, user]);

  const problem = useMemo(() => {
    if (!form) return '';
    if (!form.company.name.trim()) return 'The company name cannot be empty.';
    const c = form.components;
    if (c.some((x) => !x.label.trim())) return 'Every line needs a name (or remove the empty one).';
    if (!c.some((x) => x.kind === 'earning')) return 'A payslip needs at least one earning line (for example Basic).';
    for (const g of GROUPS) {
      const n = c.filter((x) => x.kind === g.kind).length;
      if (n > MAX_PER_KIND[g.kind]) return `At most ${MAX_PER_KIND[g.kind]} ${g.noun} lines are allowed.`;
      const names = new Set();
      for (const x of c.filter((y) => y.kind === g.kind)) {
        const k = x.label.trim().toLowerCase();
        if (names.has(k)) return `There are two ${g.noun} lines named "${x.label.trim()}". Give each its own name.`;
        names.add(k);
      }
    }
    if (c.some((x) => x.defaultAmount !== '' && (!Number.isFinite(Number(x.defaultAmount)) || Number(x.defaultAmount) < 0))) return 'Amounts must be numbers that are not negative.';
    if (c.some((x) => Number(x.defaultAmount) > MAX)) return `An amount is too large (the most allowed is ₹${MAX.toLocaleString('en-IN')}). Please check the figure.`;
    const gross = c.filter((x) => x.kind === 'earning').reduce((t, x) => t + num(x.defaultAmount), 0);
    const taken = c.filter((x) => x.kind === 'deduction').reduce((t, x) => t + num(x.defaultAmount), 0);
    if (taken > gross) return 'The default deductions are more than the default earnings. Please check the figures.';
    return '';
  }, [form]);

  const save = async (e) => {
    e.preventDefault();
    if (problem) { showToast(problem, 'error'); return; }
    setSaving(true);
    try {
      const ordered = GROUPS.flatMap((g) => form.components.filter((c) => c.kind === g.kind));
      const res = await hrService.updateHrSettings({
        payslip: {
          company: form.company,
          footerNote: form.footerNote,
          autoGenerate: form.autoGenerate,
          autoEmail: form.autoEmail,
          components: ordered.map((c) => ({ ...(c.key ? { key: c.key } : {}), label: c.label.trim(), kind: c.kind, defaultAmount: num(c.defaultAmount) })),
          defaultStructure: { enabled: form.defaultsEnabled }
        }
      });
      if (res.success) {
        showToast('Payslip settings saved.', 'success');
        load(); // new lines now have their ids
      } else {
        showToast(res.message || 'Could not save the payslip settings.', 'error');
      }
    } catch (err) {
      showToast(getErrorMessage(err, 'Could not save the payslip settings.'), 'error');
    } finally {
      setSaving(false);
    }
  };

  if (error) return <section className="glass-panel edit-section"><p className="field-error" role="alert">{error}</p></section>;
  if (!form) return null;

  return (
    <section className="glass-panel edit-section" aria-label="Payslips">
      <div className="edit-section-head"><h3><FileText size={15} /> Payslips</h3></div>
      <p className="hr-queue-meta">Everything on a payslip is yours to change: the letterhead, and the lines themselves - add, rename, reorder or remove any earning, deduction or employer contribution. The preview below shows the page exactly as it will appear in the app and in the PDF.</p>

      <form onSubmit={save} className="hr-payslip-settings">
        <div className="edit-section-head"><h3>Letterhead</h3></div>
        <div className="hr-onboard-grid">
          {COMPANY_FIELDS.map(([key, label]) => (
            <div className="form-group" key={key} style={key === 'address' ? { gridColumn: '1 / -1' } : undefined}>
              <label className="form-label" htmlFor={`ps-company-${key}`}>{label}</label>
              <input id={`ps-company-${key}`} className="form-input" value={form.company[key]} onChange={(e) => setCompany(key, e.target.value)} maxLength={key === 'address' ? 300 : 120} />
            </div>
          ))}
          <div className="form-group" style={{ gridColumn: '1 / -1' }}>
            <label className="form-label" htmlFor="ps-footer">Footer line</label>
            <input id="ps-footer" className="form-input" value={form.footerNote} onChange={(e) => setForm((f) => ({ ...f, footerNote: e.target.value }))} maxLength={200} />
          </div>
        </div>

        <div className="edit-section-head"><h3>Payslip lines</h3></div>
        <p className="hr-queue-meta">The amount typed on a line is its <strong>default</strong>: what a new payslip starts with. On any one payslip you can still change it, add a line just for that month, or drop one.</p>
        {GROUPS.map((g) => {
          const indexes = form.components.map((c, i) => (c.kind === g.kind ? i : -1)).filter((i) => i >= 0);
          return (
            <fieldset className="hr-line-group" key={g.kind}>
              <legend>{g.title}</legend>
              <p className="hr-queue-meta">{g.hint}</p>
              {indexes.length === 0 && <p className="hr-queue-meta"><em>None yet.</em></p>}
              {indexes.map((i, pos) => {
                const c = form.components[i];
                const name = c.label.trim() || `new ${g.noun}`;
                return (
                  <div className="hr-line-row" key={`${c.key || 'new'}-${i}`}>
                    <input className="form-input hr-line-name" aria-label={`Name of ${g.noun} ${pos + 1}`} placeholder={`Name of the ${g.noun}`} value={c.label} maxLength={40} onChange={(e) => patchLine(i, { label: e.target.value })} />
                    <input className="form-input hr-line-amount" aria-label={`Default amount for ${name}`} type="number" inputMode="decimal" min="0" max={MAX} step="0.01" placeholder="0" value={c.defaultAmount} onChange={(e) => patchLine(i, { defaultAmount: e.target.value })} />
                    <span className="hr-line-tools">
                      <button type="button" className="hr-chat-widget-icon-btn" aria-label={`Move ${name} up`} disabled={pos === 0} onClick={() => moveLine(i, -1)}><ArrowUp size={15} /></button>
                      <button type="button" className="hr-chat-widget-icon-btn" aria-label={`Move ${name} down`} disabled={pos === indexes.length - 1} onClick={() => moveLine(i, 1)}><ArrowDown size={15} /></button>
                      <button type="button" className="hr-chat-widget-icon-btn is-danger" aria-label={`Remove ${name}`} onClick={() => removeLine(i)}><Trash2 size={15} /></button>
                    </span>
                  </div>
                );
              })}
              <div className="page-actions">
                <button type="button" className="btn btn-outline btn-sm" disabled={indexes.length >= MAX_PER_KIND[g.kind]} onClick={() => addLine(g.kind)}><Plus size={14} /> {g.add}</button>
                {g.kind === 'employer' && QUICK_EMPLOYER.filter((q) => !form.components.some((c) => c.kind === 'employer' && c.label.trim().toLowerCase() === q.toLowerCase())).map((q) => (
                  <button type="button" className="btn btn-outline btn-sm" key={q} disabled={indexes.length >= MAX_PER_KIND[g.kind]} onClick={() => addLine('employer', q)}><Plus size={14} /> {q}</button>
                ))}
              </div>
            </fieldset>
          );
        })}

        <div className="edit-section-head"><h3>Automatic payslips</h3></div>
        <label className="hr-notif-check"><input type="checkbox" checked={form.autoGenerate} onChange={(e) => setForm((f) => ({ ...f, autoGenerate: e.target.checked }))} /> <span>Make each month's payslip automatically, on day {form.drawDay} (the payslip draw day above), carrying forward the lines and amounts from the person's last payslip</span></label>
        <label className="hr-notif-check"><input type="checkbox" checked={form.autoEmail} onChange={(e) => setForm((f) => ({ ...f, autoEmail: e.target.checked }))} /> <span>Email each payslip to the employee on that day</span></label>
        <label className="hr-notif-check"><input type="checkbox" checked={form.defaultsEnabled} onChange={(e) => setForm((f) => ({ ...f, defaultsEnabled: e.target.checked }))} /> <span>Also make a payslip for verified employees who do not have one yet, from the default amounts above. Each person can then be adjusted on the Payroll screen, and later months carry their figures forward.</span></label>

        {problem && <p className="field-error" role="alert">{problem}</p>}
        <div className="page-actions"><button type="submit" className="btn btn-primary" disabled={saving}><Save size={15} /> {saving ? 'Saving…' : 'Save payslip settings'}</button></div>
      </form>

      <div className="edit-section-head"><h3>Preview</h3></div>
      <PayslipViewer slip={preview} company={form.company} footerNote={form.footerNote} />
    </section>
  );
};

export default PayslipSettingsPanel;
