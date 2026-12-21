import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, Banknote, Download, Mail, Receipt, RefreshCw, Wallet } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import hrService from '../../services/hrService';
import { getErrorMessage } from '../../services/api';
import PageLoader from '../../components/PageLoader';
import { downloadPayslip } from '../../utils/payslipPdf';
import '../itineraries.css';
import '../../components/hr/hrShell.css';

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const money = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
const now = new Date();

const EARNING_FIELDS = [['basicDA', 'Basic + DA'], ['hra', 'HRA'], ['cca', 'CCA'], ['otherAllowances', 'Other allowances']];
const CONTRIBUTION_FIELDS = [['pfEmployee', 'PF (employee)'], ['pfEmployer', 'PF (employer)'], ['esi', 'ESI']];
const DEDUCTION_FIELDS = [['professionalTax', 'Professional tax'], ['incomeTax', 'Income tax'], ['otherDeductions', 'Other deductions']];

const blankAmounts = (fields) => Object.fromEntries(fields.map(([key]) => [key, '']));

const PayslipCard = ({ slip, canEmail, onEmail }) => {
  const { showToast } = useToast();
  const [downloading, setDownloading] = useState(false);

  const download = async () => {
    setDownloading(true);
    try {
      await downloadPayslip(slip);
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

      <div className="hr-payslip-columns">
        <div className="hr-payslip-col">
          <h4>Earnings</h4>
          {EARNING_FIELDS.map(([key, label]) => (
            <div className="hr-payslip-row" key={key}><span>{label}</span><span>{money(slip.earnings?.[key])}</span></div>
          ))}
          <div className="hr-payslip-row is-total"><span>Gross earnings</span><span>{money(slip.grossEarnings)}</span></div>
        </div>
        <div className="hr-payslip-col">
          <h4>Deductions</h4>
          {DEDUCTION_FIELDS.map(([key, label]) => (
            <div className="hr-payslip-row" key={key}><span>{label}</span><span>{money(slip.deductions?.[key])}</span></div>
          ))}
          <div className="hr-payslip-row"><span>PF (employee)</span><span>{money(slip.contributions?.pfEmployee)}</span></div>
          <div className="hr-payslip-row is-total"><span>Total deductions</span><span>{money(slip.totalDeductions)}</span></div>
        </div>
      </div>

      <p className="hr-payslip-words">{slip.netPayableWords}</p>
      <div className="page-actions">
        <button type="button" className="btn btn-outline btn-sm" disabled={downloading} onClick={download}>
          <Download size={14} /> {downloading ? 'Preparing…' : 'Download PDF'}
        </button>
        {canEmail && (
          <button type="button" className="btn btn-outline btn-sm" onClick={() => onEmail(slip)}>
            <Mail size={14} /> {slip.emailedAt ? 'Re-send email' : 'Email payslip'}
          </button>
        )}
      </div>
    </div>
  );
};

const MyPayslips = () => {
  const [slips, setSlips] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const res = await hrService.listPayslips();
      if (res.success) setSlips(res.data);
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
      {slips.map((slip) => <PayslipCard key={slip._id} slip={slip} canEmail={false} />)}
    </div>
  );
};

const AdminPayroll = () => {
  const { showToast } = useToast();
  const [employees, setEmployees] = useState([]);
  const [userId, setUserId] = useState('');
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [year, setYear] = useState(now.getFullYear());
  const [earnings, setEarnings] = useState(blankAmounts(EARNING_FIELDS));
  const [contributions, setContributions] = useState(blankAmounts(CONTRIBUTION_FIELDS));
  const [deductions, setDeductions] = useState(blankAmounts(DEDUCTION_FIELDS));
  const [slips, setSlips] = useState([]);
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
    if (res.success) setSlips(res.data);
  }, []);
  useEffect(() => { loadSlips(userId); }, [userId, loadSlips]);

  const amount = (key, map) => Number(map[key]) || 0;

  const generate = async (e) => {
    e.preventDefault();
    if (!userId) { showToast('Pick an employee first.', 'error'); return; }
    setSaving(true);
    try {
      const payload = {
        userId,
        month: Number(month),
        year: Number(year),
        earnings: Object.fromEntries(EARNING_FIELDS.map(([key]) => [key, amount(key, earnings)])),
        contributions: Object.fromEntries(CONTRIBUTION_FIELDS.map(([key]) => [key, amount(key, contributions)])),
        deductions: Object.fromEntries(DEDUCTION_FIELDS.map(([key]) => [key, amount(key, deductions)]))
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

          {EARNING_FIELDS.map(([key, label]) => (
            <div className="form-group" key={key}>
              <label className="form-label" htmlFor={`earn-${key}`}>{label}</label>
              <input id={`earn-${key}`} type="number" className="form-input" value={earnings[key]} onChange={(e) => setEarnings((m) => ({ ...m, [key]: e.target.value }))} />
            </div>
          ))}
          {CONTRIBUTION_FIELDS.map(([key, label]) => (
            <div className="form-group" key={key}>
              <label className="form-label" htmlFor={`contrib-${key}`}>{label}</label>
              <input id={`contrib-${key}`} type="number" className="form-input" value={contributions[key]} onChange={(e) => setContributions((m) => ({ ...m, [key]: e.target.value }))} />
            </div>
          ))}
          {DEDUCTION_FIELDS.map(([key, label]) => (
            <div className="form-group" key={key}>
              <label className="form-label" htmlFor={`ded-${key}`}>{label}</label>
              <input id={`ded-${key}`} type="number" className="form-input" value={deductions[key]} onChange={(e) => setDeductions((m) => ({ ...m, [key]: e.target.value }))} />
            </div>
          ))}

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
            {slips.map((slip) => <PayslipCard key={slip._id} slip={slip} canEmail onEmail={email} />)}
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
