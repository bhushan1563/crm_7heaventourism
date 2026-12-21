import React from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import PayslipDocument, { MONTH_NAMES, DEFAULT_COMPANY, DEFAULT_FOOTER } from '../components/hr/payslip/PayslipDocument';

// html2canvas and jspdf are large, so they are loaded only when a payslip is actually downloaded.

export { MONTH_NAMES };

const PAGE_W = 794;
const PAGE_H = 1123;

const waitForImages = (root) =>
  Promise.all(
    Array.from(root.querySelectorAll('img')).map((img) =>
      img.complete && img.naturalWidth ? Promise.resolve() : new Promise((resolve) => { img.onload = resolve; img.onerror = resolve; })
    )
  );

/**
 * Builds the payslip PDF: the payslip page (components/hr/payslip/PayslipDocument) is drawn off-screen at full A4 size
 * and captured edge to edge onto one A4 sheet - the same page people see in the app, in the CRM document theme.
 * `slip.user` must be populated (see payrollController's listPayslips). `company` / `footerNote` come from HR Settings.
 */
export const buildPayslipPdf = async (slip, company = DEFAULT_COMPANY, footerNote = DEFAULT_FOOTER) => {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas'), import('jspdf')]);

  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  host.style.cssText = `position:fixed;left:-10000px;top:0;width:${PAGE_W}px;height:${PAGE_H}px;pointer-events:none;`;
  document.body.appendChild(host);
  const root = createRoot(host);
  try {
    flushSync(() => root.render(React.createElement(PayslipDocument, { slip, company, footerNote })));
    await waitForImages(host);
    if (document.fonts?.ready) await document.fonts.ready; // the document's own serif and sans fonts, not a fallback
    await new Promise((resolve) => setTimeout(resolve, 80)); // lets the page re-fit itself once the real fonts are in

    const page = host.firstElementChild;
    const canvas = await html2canvas(page, { scale: 2.5, useCORS: true, backgroundColor: '#fffcf4', logging: false, width: PAGE_W, height: PAGE_H, windowWidth: PAGE_W });

    const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
    pdf.addImage(canvas.toDataURL('image/jpeg', 0.95), 'JPEG', 0, 0, 210, 297, undefined, 'FAST');
    return pdf;
  } finally {
    root.unmount();
    host.remove();
  }
};

/** Builds and downloads the payslip PDF for one person/month. */
export const downloadPayslip = async (slip, company, footerNote) => {
  const doc = await buildPayslipPdf(slip, company, footerNote);
  const employee = slip.user || {};
  const namePart = `${employee.firstName || ''}_${employee.lastName || ''}`.replace(/\s+/g, '') || 'Payslip';
  doc.save(`${namePart}_${MONTH_NAMES[slip.month - 1]}_${slip.year}.pdf`);
};

export default downloadPayslip;
