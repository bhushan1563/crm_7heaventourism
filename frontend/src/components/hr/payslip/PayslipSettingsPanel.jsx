import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { FileText, Save } from 'lucide-react';
import { useToast } from '../../../context/ToastContext';
import { useAuth } from '../../../context/AuthContext';
import hrService from '../../../services/hrService';
import { getErrorMessage } from '../../../services/api';
import { amountInWords } from '../../../utils/numberWords';
import PayslipViewer from './PayslipViewer';
import { DEFAULT_COMPANY, DEFAULT_FOOTER } from './PayslipDocument';
import '../../../pages/itineraries.css';
import '../hrShell.css';

const EARNING_FIELDS = [['basicDA', 'Basic + DA'], ['hra', 'HRA'], ['cca', 'CCA'], ['otherAllowances', 'Other allowances']];
const CONTRIBUTION_FIELDS = [['pfEmployee', 'PF (employee)'], ['pfEmployer', 'PF (employer)'], ['esi', 'ESI']];
const DEDUCTION_FIELDS = [['professionalTax', 'Professional tax'], ['incomeTax', 'Income tax'], ['otherDeductions', 'Other deductions']];
const COMPANY_FIELDS = [['name', 'Company name'], ['tagline', 'Tagline'], ['address', 'Address'], ['phone', 'Phone'], ['email', 'Email'], ['website', 'Website']];
const MAX = 10000000;

const emptyStructure = () => ({
  enabled: false,
  earnings: { basicDA: '', hra: '', cca: '', otherAllowances: '' },
  contributions: { pfEmployee: '', pfEmployer: '', esi: '' },
  deductions: { professionalTax: '', incomeTax: '', otherDeductions: '' }
});
const num = (v) => Number(v) || 0;
const sum = (obj, keys) => keys.reduce((t, [k]) => t + num(obj[k]), 0);

/** HR Settings > Payslips: the letterhead printed on every payslip, whether payslips are made and emailed automatically, and a
 * default salary structure for people who have no payslip yet - with a live preview of the page as it will print. */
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
      const d = p.defaultStructure || {};
      setForm({
        company: { ...DEFAULT_COMPANY, ...(p.company || {}) },
        footerNote: p.footerNote ?? DEFAULT_FOOTER,
        autoGenerate: p.autoGenerate !== false,
        autoEmail: p.autoEmail !== false,
        defaultStructure: {
          enabled: Boolean(d.enabled),
          earnings: { ...emptyStructure().earnings, ...Object.fromEntries(Object.entries(d.earnings || {}).map(([k, v]) => [k, v || ''])) },
          contributions: { ...emptyStructure().contributions, ...Object.fromEntries(Object.entries(d.contributions || {}).map(([k, v]) => [k, v || ''])) },
          deductions: { ...emptyStructure().deductions, ...Object.fromEntries(Object.entries(d.deductions || {}).map(([k, v]) => [k, v || ''])) }
        },
        drawDay: res.data.payslipDrawDay || 5
      });
    } catch (err) {
      setError(getErrorMessage(err, 'Payslip settings could not be loaded.'));
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const setCompany = (key, value) => setForm((f) => ({ ...f, company: { ...f.company, [key]: value } }));
  const setAmount = (group, key, value) => setForm((f) => ({ ...f, defaultStructure: { ...f.defaultStructure, [group]: { ...f.defaultStructure[group], [key]: value } } }));

  // The page as it will print, with the structure typed here (or sample figures when none is typed yet).
  const preview = useMemo(() => {
    if (!form) return null;
    const d = form.defaultStructure;
    const typed = sum(d.earnings, EARNING_FIELDS) > 0;
    const earnings = typed ? Object.fromEntries(EARNING_FIELDS.map(([k]) => [k, num(d.earnings[k])])) : { basicDA: 28000, hra: 11200, cca: 2500, otherAllowances: 3300 };
    const contributions = typed ? Object.fromEntries(CONTRIBUTION_FIELDS.map(([k]) => [k, num(d.contributions[k])])) : { pfEmployee: 3360, pfEmployer: 3360, esi: 0 };
    const deductions = typed ? Object.fromEntries(DEDUCTION_FIELDS.map(([k]) => [k, num(d.deductions[k])])) : { professionalTax: 200, incomeTax: 1500, otherDeductions: 0 };
    const gross = Object.values(earnings).reduce((a, b) => a + b, 0);
    const taken = contributions.pfEmployee + Object.values(deductions).reduce((a, b) => a + b, 0);
    const net = Math.max(0, gross - taken);
    const now = new Date();
    return {
      month: now.getMonth() + 1, year: now.getFullYear(), earnings, contributions, deductions,
      grossEarnings: gross, totalDeductions: taken, netPayable: net, netPayableWords: amountInWords(net),
      generatedAt: now.toISOString(), generatedByName: `${user?.firstName || ''} ${user?.lastName || ''}`.trim() || 'HR',
      user: { firstName: 'Asha', lastName: 'Rao', employeeId: 'EMP-4F2A91', role: 'Sales', email: 'asha.rao@example.com', department: { name: 'Operations' } }
    };
  }, [form, user]);

  const problem = useMemo(() => {
    if (!form) return '';
    const d = form.defaultStructure;
    const all = [...EARNING_FIELDS.map(([k]) => d.earnings[k]), ...CONTRIBUTION_FIELDS.map(([k]) => d.contributions[k]), ...DEDUCTION_FIELDS.map(([k]) => d.deductions[k])];
    if (all.some((v) => v !== '' && (!Number.isFinite(Number(v)) || Number(v) < 0))) return 'Amounts must be numbers that are not negative.';
    if (all.some((v) => Number(v) > MAX)) return `An amount is too large (the most allowed is ₹${MAX.toLocaleString('en-IN')}). Please check the figure.`;
    const gross = sum(d.earnings, EARNING_FIELDS);
    const taken = num(d.contributions.pfEmployee) + sum(d.deductions, DEDUCTION_FIELDS);
    if (taken > gross) return 'The deductions are more than the earnings. Please check the figures.';
    if (!form.company.name.trim()) return 'The company name cannot be empty.';
    return '';
  }, [form]);

  const save = async (e) => {
    e.preventDefault();
    if (problem) { showToast(problem, 'error'); return; }
    setSaving(true);
    try {
      const d = form.defaultStructure;
      const group = (keys, src) => Object.fromEntries(keys.map(([k]) => [k, num(src[k])]));
      const res = await hrService.updateHrSettings({
        payslip: {
          company: form.company,
          footerNote: form.footerNote,
          autoGenerate: form.autoGenerate,
          autoEmail: form.autoEmail,
          defaultStructure: { enabled: d.enabled, earnings: group(EARNING_FIELDS, d.earnings), contributions: group(CONTRIBUTION_FIELDS, d.contributions), deductions: group(DEDUCTION_FIELDS, d.deductions) }
        }
      });
      showToast(res.success ? 'Payslip settings saved.' : res.message || 'Could not save the payslip settings.', res.success ? 'success' : 'error');
    } catch (err) {
      showToast(getErrorMessage(err, 'Could not save the payslip settings.'), 'error');
    } finally {
      setSaving(false);
    }
  };

  if (error) return <section className="glass-panel edit-section"><p className="field-error" role="alert">{error}</p></section>;
  if (!form) return null;

  const amountInput = (group, fields) => fields.map(([key, label]) => (
    <div className="form-group" key={key}>
      <label className="form-label" htmlFor={`ps-${group}-${key}`}>{label}</label>
      <input id={`ps-${group}-${key}`} type="number" inputMode="decimal" min="0" max={MAX} step="0.01" className="form-input" value={form.defaultStructure[group][key]} onChange={(e) => setAmount(group, key, e.target.value)} />
    </div>
  ));

  return (
    <section className="glass-panel edit-section" aria-label="Payslips">
      <div className="edit-section-head"><h3><FileText size={15} /> Payslips</h3></div>
      <p className="hr-queue-meta">Everything printed on a payslip, and how payslips are made. Change it here and the preview below shows the page exactly as it will appear in the app and in the PDF.</p>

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

        <div className="edit-section-head"><h3>Automatic payslips</h3></div>
        <label className="hr-notif-check"><input type="checkbox" checked={form.autoGenerate} onChange={(e) => setForm((f) => ({ ...f, autoGenerate: e.target.checked }))} /> <span>Make each month's payslip automatically, on day {form.drawDay} (the payslip draw day above), carrying forward the figures from the person's last payslip</span></label>
        <label className="hr-notif-check"><input type="checkbox" checked={form.autoEmail} onChange={(e) => setForm((f) => ({ ...f, autoEmail: e.target.checked }))} /> <span>Email each payslip to the employee on that day</span></label>

        <div className="edit-section-head"><h3>Default salary structure</h3></div>
        <label className="hr-notif-check"><input type="checkbox" checked={form.defaultStructure.enabled} onChange={(e) => setForm((f) => ({ ...f, defaultStructure: { ...f.defaultStructure, enabled: e.target.checked } }))} /> <span>Also make a payslip, from the figures below, for verified employees who do not have a payslip yet. Each person can then be adjusted on the Payroll screen, and later months carry their figures forward.</span></label>
        <div className="hr-onboard-grid">{amountInput('earnings', EARNING_FIELDS)}</div>
        <div className="hr-onboard-grid">{amountInput('contributions', CONTRIBUTION_FIELDS)}</div>
        <div className="hr-onboard-grid">{amountInput('deductions', DEDUCTION_FIELDS)}</div>

        {problem && <p className="field-error" role="alert">{problem}</p>}
        <div className="page-actions"><button type="submit" className="btn btn-primary" disabled={saving}><Save size={15} /> {saving ? 'Saving…' : 'Save payslip settings'}</button></div>
      </form>

      <div className="edit-section-head"><h3>Preview</h3></div>
      <PayslipViewer slip={preview} company={form.company} footerNote={form.footerNote} />
    </section>
  );
};

export default PayslipSettingsPanel;
