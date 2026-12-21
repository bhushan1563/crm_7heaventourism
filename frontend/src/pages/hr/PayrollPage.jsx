import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, Banknote, Plus, Receipt, RefreshCw, Trash2, Wallet } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import hrService from '../../services/hrService';
import { getErrorMessage } from '../../services/api';
import PageLoader from '../../components/PageLoader';
import { downloadPayslip } from '../../utils/payslipPdf';
import PayslipViewer from '../../components/hr/payslip/PayslipViewer';
import { totalsFromLines } from '../../utils/payslipLines';
import '../itineraries.css';
import '../../components/hr/hrShell.css';

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const money = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
const now = new Date();

const KIND_GROUPS = [
  { kind: 'earning', title: 'Earnings', add: 'Add an earning' },
  { kind: 'deduction', title: 'Deductions', add: 'Add a deduction' },
  { kind: 'employer', title: 'Employer contributions (not deducted from the pay)', add: 'Add an employer contribution' }
];
const toFormLines = (lines) => lines.map((l, i) => ({ id: `${l.key || 'new'}-${i}`, key: l.key || '', label: l.label, kind: l.kind, amount: l.amount ? String(l.amount) : '' }));

const PayslipCard = ({ slip, company, footerNote, canEmail, onEmail }) => {
  const { showToast } = useToast();
  const [downloading, setDownloading] = useState(false);

  const download = async () => {
    setDownloading(true);
    try {
      await downloadPayslip(slip, company, footerNote);
    } catch {
      showToast('Could not generate the payslip PDF. Please try again.', 'error');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="hr-payslip-card">
      <div className="hr-payslip-head">
        <span className="hr-payslip-month-badge"><Receipt size={13} /> {MONTH_NAMES[slip.month - 1]} {slip.year}</span>
        <div className="hr-payslip-net">
          <span className="hr-payslip-net-label">Net payable</span>
          <span className="hr-payslip-net-value">{money(slip.netPayable)}</span>
        </div>
      </div>
      {/* The payslip exactly as the PDF: one A4 page in the CRM document theme, scaled to fit the screen. */}
      <PayslipViewer
        slip={slip}
        company={company}
        footerNote={footerNote}
        onDownload={download}
        downloading={downloading}
        onEmail={canEmail ? () => onEmail(slip) : undefined}
        emailLabel={slip.emailedAt ? 'Re-send email' : 'Email payslip'}
      />
    </div>
  );
};

const MyPayslips = () => {
  const [slips, setSlips] = useState([]);
  const [letterhead, setLetterhead] = useState({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const res = await hrService.listPayslips();
      if (res.success) { setSlips(res.data); setLetterhead({ company: res.company, footerNote: res.footerNote }); }
      else setLoadError(res.message || 'Your payslips could not be loaded.');
    } catch (err) {
      setLoadError(getErrorMessage(err, 'Your payslips could not be loaded.'));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  if (loading) return <PageLoader label="Loading your payslips…" />;
  if (loadError) return <div className="hr-soon" role="alert"><AlertCircle size={28} /><p>{loadError}</p></div>;
  if (slips.length === 0) {
    return (
      <div className="hr-soon">
        <Wallet size={28} />
        <h3>No payslips yet</h3>
        <p>Your payslip will appear here once HR generates it for the month - usually drawn on a fixed day each month.</p>
      </div>
    );
  }

  return (
    <div className="hr-payslip-grid">
      {slips.map((slip) => <PayslipCard key={slip._id} slip={slip} {...letterhead} canEmail={false} />)}
    </div>
  );
};

const AdminPayroll = () => {
  const { showToast } = useToast();
  const [employees, setEmployees] = useState([]);
  const [userId, setUserId] = useState('');
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [year, setYear] = useState(now.getFullYear());
  const [lines, setLines] = useState([]); // this payslip's lines: the company's lines (or the employee's last payslip) to start with
  const [startedFrom, setStartedFrom] = useState('');
  const [slips, setSlips] = useState([]);
  const [letterhead, setLetterhead] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const loadEmployees = useCallback(async () => {
    setLoading(true);
    try {
      const res = await hrService.listEmployees();
      if (res.success) setEmployees(res.data);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { loadEmployees(); }, [loadEmployees]);

  const loadSlips = useCallback(async (forUserId) => {
    if (!forUserId) { setSlips([]); return; }
    const res = await hrService.listPayslips(forUserId);
    if (res.success) { setSlips(res.data); setLetterhead({ company: res.company, footerNote: res.footerNote }); }
  }, []);
  useEffect(() => { loadSlips(userId); }, [userId, loadSlips]);

  // The form starts from the employee's latest payslip (same lines, same amounts) or, for a first payslip, the company's own
  // lines with their default amounts. Everything can then be changed, added to or removed for this payslip.
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await hrService.getPayslipForm(userId);
        if (!alive || !res.success) return;
        if (res.data.latest) {
          setLines(toFormLines(res.data.latest.lines));
          setStartedFrom(`Started from their ${MONTH_NAMES[res.data.latest.month - 1]} ${res.data.latest.year} payslip.`);
        } else {
          setLines(toFormLines(res.data.components.map((c) => ({ key: c.key, label: c.label, kind: c.kind, amount: c.defaultAmount }))));
          setStartedFrom(userId ? 'Started from the company\'s default lines.' : '');
        }
      } catch { /* the form stays as it was */ }
    })();
    return () => { alive = false; };
  }, [userId]);

  const patchLine = (id, patch) => setLines((list) => list.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  const removeLine = (id) => setLines((list) => list.filter((l) => l.id !== id));
  const addLine = (kind) => setLines((list) => [...list, { id: `new-${Date.now()}-${list.length}`, key: '', label: '', kind, amount: '' }]);
  const totals = totalsFromLines(lines.map((l) => ({ kind: l.kind, amount: Number(l.amount) || 0 })));

  const generate = async (e) => {
    e.preventDefault();
    if (!userId) { showToast('Pick an employee first.', 'error'); return; }
    setSaving(true);
    try {
      const payload = {
        userId,
        month: Number(month),
        year: Number(year),
        lines: lines.map((l) => ({ ...(l.key ? { key: l.key } : {}), label: l.label.trim(), kind: l.kind, amount: Number(l.amount) || 0 }))
      };
      const res = await hrService.generatePayslip(payload);
      if (res.success) {
        showToast('Payslip generated.', 'success');
        loadSlips(userId);
      } else {
        showToast(res.message || 'Could not generate the payslip.', 'error');
      }
    } catch (err) {
      showToast(getErrorMessage(err, 'Could not generate the payslip.'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const email = async (slip) => {
    try {
      const res = await hrService.emailPayslip(slip._id);
      if (res.success) {
        showToast('Payslip emailed.', 'success');
        loadSlips(userId);
      } else {
        showToast(res.message || 'Could not email the payslip.', 'error');
      }
    } catch (err) {
      showToast(getErrorMessage(err, 'Could not email the payslip.'), 'error');
    }
  };

  if (loading) return <PageLoader label="Loading employees…" />;

  return (
    <>
      <section className="glass-panel edit-section">
        <div className="edit-section-head"><h3><Receipt size={16} /> Generate a payslip</h3></div>
        <form onSubmit={generate} className="hr-payroll-form">
          <div className="form-group">
            <label className="form-label" htmlFor="payroll-employee">Employee</label>
            <select id="payroll-employee" className="form-select" value={userId} onChange={(e) => setUserId(e.target.value)} required>
              <option value="">Select an employee</option>
              {employees.map((emp) => <option key={emp._id} value={emp._id}>{emp.firstName} {emp.lastName}</option>)}
            </select>
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="payroll-month">Month</label>
            <select id="payroll-month" className="form-select" value={month} onChange={(e) => setMonth(e.target.value)}>
              {MONTH_NAMES.map((name, idx) => <option key={name} value={idx + 1}>{name}</option>)}
            </select>
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="payroll-year">Year</label>
            <input id="payroll-year" type="number" className="form-input" value={year} onChange={(e) => setYear(e.target.value)} />
          </div>

          <div className="hr-payroll-lines" style={{ gridColumn: '1 / -1' }}>
            {startedFrom && <p className="hr-queue-meta">{startedFrom} Change any amount, rename a line, remove it, or add a line just for this payslip.</p>}
            {KIND_GROUPS.map((g) => {
              const rows = lines.filter((l) => l.kind === g.kind);
              return (
                <fieldset className="hr-line-group" key={g.kind}>
                  <legend>{g.title}</legend>
                  {rows.length === 0 && <p className="hr-queue-meta"><em>None on this payslip.</em></p>}
                  {rows.map((l) => (
                    <div className="hr-line-row" key={l.id}>
                      <input className="form-input hr-line-name" aria-label={`Name of line ${l.label || '(new)'}`} placeholder="Name of the line" value={l.label} maxLength={40} onChange={(e) => patchLine(l.id, { label: e.target.value })} />
                      <input className="form-input hr-line-amount" aria-label={l.label || 'New line'} type="number" inputMode="decimal" min="0" max="10000000" step="0.01" placeholder="0" value={l.amount} onChange={(e) => patchLine(l.id, { amount: e.target.value })} />
                      <span className="hr-line-tools"><button type="button" className="hr-chat-widget-icon-btn is-danger" aria-label={`Remove ${l.label || 'this line'}`} onClick={() => removeLine(l.id)}><Trash2 size={15} /></button></span>
                    </div>
                  ))}
                  <button type="button" className="btn btn-outline btn-sm" onClick={() => addLine(g.kind)}><Plus size={14} /> {g.add}</button>
                </fieldset>
              );
            })}
            <p className="hr-payroll-totals" aria-live="polite">Gross {money(totals.grossEarnings)} - Deductions {money(totals.totalDeductions)} = <strong>Net payable {money(totals.netPayable)}</strong></p>
          </div>

          <div className="page-actions">
            <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Generating…' : 'Generate payslip'}</button>
          </div>
        </form>
      </section>

      <section className="glass-panel edit-section">
        <div className="edit-section-head">
          <h3>Payslips for this employee</h3>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => loadSlips(userId)}><RefreshCw size={14} /> Refresh</button>
        </div>
        {!userId ? (
          <div className="hr-soon">
            <Banknote size={28} />
            <p>Select an employee above to see their payslips.</p>
          </div>
        ) : slips.length === 0 ? (
          <div className="hr-soon">
            <Wallet size={28} />
            <p>No payslips generated yet for this employee.</p>
          </div>
        ) : (
          <div className="hr-payslip-grid">
            {slips.map((slip) => <PayslipCard key={slip._id} slip={slip} {...letterhead} canEmail onEmail={email} />)}
          </div>
        )}
      </section>
    </>
  );
};

/** Admin generates/emails payslips per employee; everyone else sees their own payslip history. */
export const PayrollPage = () => {
  const { user } = useAuth();
  const isAdmin = user?.role === 'Admin' || user?.role === 'SuperAdmin';

  return (
    <div className="hr-page">
      <div className="page-header">
        <div className="page-header-text">
          <h2 className="page-title">Payroll &amp; Salary</h2>
          <p className="page-subtitle">{isAdmin ? 'Generate and email monthly payslips.' : 'Your payslip history.'}</p>
        </div>
      </div>
      {isAdmin ? <AdminPayroll /> : <MyPayslips />}
    </div>
  );
};

export default PayrollPage;
