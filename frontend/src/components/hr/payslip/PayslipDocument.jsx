import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import logoImg from '../../../assets/logo.webp';
import { fullAddress } from '../../../utils/companyHeader';
import { linesOfPayslip } from '../../../utils/payslipLines';
import './payslipDoc.css';

export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export const DEFAULT_COMPANY = {
  name: '7HEAVEN TOURISM',
  tagline: 'Travel with the Trust',
  address: '405 (FOF) Kanha Capital, Above IDFC bank, Opp Express Tower Hotel, Alkapuri 390007, Vadodara',
  phone: '+91 7862829178',
  email: 'sales@7heaventourism.in',
  website: 'www.7heaventourism.in'
};
export const DEFAULT_FOOTER = 'This is a system-generated payslip and does not require a signature.';

const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
const longDate = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
};

const Row = ({ label, value, total = false }) => (
  <div className={`ps-row${total ? ' is-total' : ''}`}>
    <span className="ps-row-label">{label}</span>
    <span className="ps-row-value">{value}</span>
  </div>
);

/**
 * One payslip as a single A4 page (794 x 1123 px, like every CRM document): the same cream paper, triple navy-and-gold frame
 * and serif/sans type as the quotations. It is the ONE layout used everywhere - shown on screen, and captured to make the
 * PDF - so the app and the downloaded file are always identical. The company logo is the only image.
 * `slip.user` should be populated (name, employee ID, department, role, email).
 */
export const PayslipDocument = ({ slip, company = DEFAULT_COMPANY, footerNote = DEFAULT_FOOTER, id }) => {
  const c = { ...DEFAULT_COMPANY, ...(company || {}) };
  const e = slip.user || {};
  const period = `${MONTH_NAMES[(slip.month || 1) - 1]} ${slip.year}`;
  // The payslip is a list of named lines (a payslip made before lines existed is converted). Rows get tighter as lines are added,
  // so any number of lines still fits the one page.
  const lines = linesOfPayslip(slip);
  const earnings = lines.filter((l) => l.kind === 'earning');
  const deductions = lines.filter((l) => l.kind === 'deduction');
  const employer = lines.filter((l) => l.kind === 'employer' && l.amount > 0);
  const rows = Math.max(earnings.length, deductions.length);
  // Start at a sensible tightness for this many lines, then measure: if anything still runs past the frame, tighten one more
  // step (and again) until it all fits. Re-checked when the fonts finish loading, which changes the text's size.
  const baseLevel = rows <= 6 ? 0 : rows <= 8 ? 1 : rows <= 11 ? 2 : rows <= 14 ? 3 : 4;
  const [level, setLevel] = useState(baseLevel);
  const inner = useRef(null);
  const overflowing = () => { const el = inner.current; return Boolean(el) && el.scrollHeight > el.clientHeight + 1; };
  useLayoutEffect(() => { setLevel(baseLevel); }, [baseLevel, lines.length, employer.length, slip.netPayableWords]);
  useLayoutEffect(() => { if (overflowing() && level < 6) setLevel((l) => l + 1); });
  useEffect(() => {
    let alive = true;
    document.fonts?.ready?.then(() => { if (alive) setLevel(baseLevel); });
    return () => { alive = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const filler = (list) => Array.from({ length: rows - list.length }, (_, i) => <div className="ps-row is-blank" key={`blank-${i}`} aria-hidden="true"><span>&nbsp;</span></div>);
  const contact = [c.phone, c.email, c.website].filter(Boolean).join('   |   ');

  return (
    <div className={`ps-page ps-lv${level}`} id={id} data-lines={lines.length}>
      <div className="ps-frame" aria-hidden="true"><i className="ps-fr1" /><i className="ps-fr2" /><i className="ps-fr3" /></div>

      <div className="ps-inner" ref={inner}>
        <header className="ps-head">
          <img className="ps-logo" src={logoImg} alt="" crossOrigin="anonymous" />
          <div className="ps-co">
            <div className="ps-co-name">{c.name}</div>
            {c.tagline && <div className="ps-co-tag">{c.tagline}</div>}
            {c.address && <div className="ps-co-addr">{fullAddress(c.address)}</div>}
          </div>
        </header>
        <div className="ps-rule" />

        <div className="ps-title">
          <span className="ps-title-main">PAYSLIP</span>
          <span className="ps-title-period">{period}</span>
        </div>

        <section className="ps-emp" aria-label="Employee details">
          <div><span>Employee name</span><b>{`${e.firstName || ''} ${e.lastName || ''}`.trim() || '-'}</b></div>
          <div><span>Employee ID</span><b>{e.employeeId || '-'}</b></div>
          <div><span>Department</span><b>{e.department?.name || '-'}</b></div>
          <div><span>Designation</span><b>{e.role || '-'}</b></div>
          <div><span>Email</span><b className="ps-email">{e.email || '-'}</b></div>
          <div><span>Pay period</span><b>{period}</b></div>
        </section>

        <section className="ps-tables">
          <div className="ps-table">
            <div className="ps-table-head"><span>Earnings</span><span>Amount</span></div>
            {earnings.map((l) => <Row key={l.key} label={l.label} value={inr(l.amount)} />)}
            {filler(earnings)}
            <Row label="Gross earnings" value={inr(slip.grossEarnings)} total />
          </div>
          <div className="ps-table">
            <div className="ps-table-head"><span>Deductions</span><span>Amount</span></div>
            {deductions.map((l) => <Row key={l.key} label={l.label} value={inr(l.amount)} />)}
            {filler(deductions)}
            <Row label="Total deductions" value={inr(slip.totalDeductions)} total />
          </div>
        </section>

        {employer.length > 0 && (
          <section className="ps-employer" aria-label="Employer contributions">
            <div className="ps-employer-head"><span>Employer contributions</span><span>Not deducted from your pay</span></div>
            <div className="ps-employer-grid">
              {employer.map((l) => <Row key={l.key} label={l.label} value={inr(l.amount)} />)}
            </div>
          </section>
        )}

        <section className="ps-net" aria-label="Net payable">
          <div className="ps-net-main">
            <span className="ps-net-label">NET PAYABLE</span>
            <span className="ps-net-amount">{inr(slip.netPayable)}</span>
          </div>
          <div className="ps-net-words">{slip.netPayableWords}</div>
          <div className="ps-net-calc">{inr(slip.grossEarnings)} gross earnings  -  {inr(slip.totalDeductions)} deductions</div>
        </section>

        <footer className="ps-foot">
          {footerNote && <div className="ps-foot-note">{footerNote}</div>}
          {contact && <div className="ps-foot-contact">{contact}</div>}
          {slip.generatedAt && <div className="ps-foot-meta">Generated on {longDate(slip.generatedAt)}{slip.generatedByName ? ` by ${slip.generatedByName}` : ''}</div>}
        </footer>
      </div>
    </div>
  );
};

export default PayslipDocument;
