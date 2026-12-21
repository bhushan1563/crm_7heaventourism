import React from 'react';
import logoImg from '../../../assets/logo.webp';
import { fullAddress } from '../../../utils/companyHeader';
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
  const employerPf = Number(slip.contributions?.pfEmployer) || 0;
  const employerEsi = Number(slip.contributions?.esi) || 0;
  const contact = [c.phone, c.email, c.website].filter(Boolean).join('   |   ');

  return (
    <div className="ps-page" id={id}>
      <div className="ps-frame" aria-hidden="true"><i className="ps-fr1" /><i className="ps-fr2" /><i className="ps-fr3" /></div>

      <div className="ps-inner">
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
            <Row label="Basic + DA" value={inr(slip.earnings?.basicDA)} />
            <Row label="HRA" value={inr(slip.earnings?.hra)} />
            <Row label="CCA" value={inr(slip.earnings?.cca)} />
            <Row label="Other allowances" value={inr(slip.earnings?.otherAllowances)} />
            <Row label="Gross earnings" value={inr(slip.grossEarnings)} total />
          </div>
          <div className="ps-table">
            <div className="ps-table-head"><span>Deductions</span><span>Amount</span></div>
            <Row label="PF (employee)" value={inr(slip.contributions?.pfEmployee)} />
            <Row label="Professional tax" value={inr(slip.deductions?.professionalTax)} />
            <Row label="Income tax" value={inr(slip.deductions?.incomeTax)} />
            <Row label="Other deductions" value={inr(slip.deductions?.otherDeductions)} />
            <Row label="Total deductions" value={inr(slip.totalDeductions)} total />
          </div>
        </section>

        {(employerPf > 0 || employerEsi > 0) && (
          <section className="ps-employer" aria-label="Employer contributions">
            <span className="ps-employer-title">Employer contributions (not deducted from your pay)</span>
            {employerPf > 0 && <span>PF (employer) <b>{inr(employerPf)}</b></span>}
            {employerEsi > 0 && <span>ESI <b>{inr(employerEsi)}</b></span>}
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
