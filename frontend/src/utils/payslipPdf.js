import logoImg from '../assets/logo.webp';
import { fullAddress } from './companyHeader';

// jspdf and jspdf-autotable are large, so they are loaded only when a payslip is actually downloaded.

export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// Same defaults printFlightVoucher uses - there is no per-document company override for payslips.
const DEFAULT_COMPANY = {
  name: '7HEAVEN TOURISM',
  tagline: 'Travel with the Trust',
  address: '405 (FOF) Kanha Capital, Above IDFC bank, Opp Express Tower Hotel, Alkapuri 390007, Vadodara',
  phone: '+91 7862829178',
  email: 'sales@7heaventourism.in',
  website: 'www.7heaventourism.in'
};

const money = (n) => `Rs. ${Number(n || 0).toLocaleString('en-IN')}`;

/** Loads the bundled logo once and redraws it onto a canvas to get a plain PNG data URL - jsPDF's addImage format
 * detection is unreliable for .webp, but every browser canvas can decode whatever <img> already loaded. */
let logoDataUrlPromise;
const logoDataUrl = () => {
  if (!logoDataUrlPromise) {
    logoDataUrlPromise = new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = img.naturalWidth;
          canvas.height = img.naturalHeight;
          canvas.getContext('2d').drawImage(img, 0, 0);
          resolve(canvas.toDataURL('image/png'));
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = logoImg;
    });
  }
  return logoDataUrlPromise;
};

/**
 * Builds a one-page payslip PDF: company letterhead (logo, name, address), the employee's details, an
 * earnings/deductions breakdown and the net payable in words - the same figures already shown on the Payroll
 * screen's PayslipCard, laid out for filing/printing. `slip.user` must be populated (see payrollController's
 * listPayslips) for the employee details to show.
 */
export const buildPayslipPdf = async (slip, company = DEFAULT_COMPANY) => {
  const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF('p', 'pt', 'a4');
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 40;

  const logo = await logoDataUrl();
  if (logo) doc.addImage(logo, 'PNG', margin, 28, 48, 48);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(11, 19, 43);
  doc.text(company.name, margin + 58, 44);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(90, 90, 90);
  doc.text(company.tagline, margin + 58, 58);
  doc.text(fullAddress(company.address), margin + 58, 70, { maxWidth: pageWidth - margin * 2 - 58 });

  doc.setDrawColor(212, 175, 55);
  doc.setLineWidth(1.2);
  doc.line(margin, 92, pageWidth - margin, 92);

  const employee = slip.user || {};
  const periodLabel = `${MONTH_NAMES[slip.month - 1]} ${slip.year}`;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(11, 19, 43);
  doc.text(`PAYSLIP FOR ${periodLabel.toUpperCase()}`, pageWidth / 2, 114, { align: 'center' });

  autoTable(doc, {
    startY: 130,
    theme: 'plain',
    styles: { fontSize: 9, cellPadding: 3, textColor: [30, 30, 30] },
    columnStyles: { 0: { fontStyle: 'bold', cellWidth: 100 }, 2: { fontStyle: 'bold', cellWidth: 100 } },
    body: [
      ['Employee name', `${employee.firstName || ''} ${employee.lastName || ''}`.trim() || '-', 'Employee ID', employee.employeeId || '-'],
      ['Department', employee.department?.name || '-', 'Designation', employee.role || '-'],
      ['Email', employee.email || '-', 'Pay period', periodLabel]
    ]
  });

  const afterHeader = doc.lastAutoTable.finalY + 14;
  const half = (pageWidth - margin * 2) / 2;

  autoTable(doc, {
    startY: afterHeader,
    head: [['Earnings', 'Amount']],
    body: [
      ['Basic + DA', money(slip.earnings?.basicDA)],
      ['HRA', money(slip.earnings?.hra)],
      ['CCA', money(slip.earnings?.cca)],
      ['Other allowances', money(slip.earnings?.otherAllowances)],
      [{ content: 'Gross earnings', styles: { fontStyle: 'bold' } }, { content: money(slip.grossEarnings), styles: { fontStyle: 'bold' } }]
    ],
    headStyles: { fillColor: [18, 24, 41], textColor: [212, 175, 55] },
    styles: { fontSize: 9.5, cellPadding: 5 },
    margin: { left: margin, right: margin + half + 8 },
    tableWidth: half - 8
  });
  const earningsEndY = doc.lastAutoTable.finalY;

  autoTable(doc, {
    startY: afterHeader,
    head: [['Deductions', 'Amount']],
    body: [
      ['PF (employee)', money(slip.contributions?.pfEmployee)],
      ['Professional tax', money(slip.deductions?.professionalTax)],
      ['Income tax', money(slip.deductions?.incomeTax)],
      ['Other deductions', money(slip.deductions?.otherDeductions)],
      [{ content: 'Total deductions', styles: { fontStyle: 'bold' } }, { content: money(slip.totalDeductions), styles: { fontStyle: 'bold' } }]
    ],
    headStyles: { fillColor: [18, 24, 41], textColor: [212, 175, 55] },
    styles: { fontSize: 9.5, cellPadding: 5 },
    margin: { left: margin + half + 8, right: margin },
    tableWidth: half - 8
  });
  const deductionsEndY = doc.lastAutoTable.finalY;

  const netY = Math.max(earningsEndY, deductionsEndY) + 24;
  doc.setFillColor(248, 249, 250);
  doc.setDrawColor(226, 232, 240);
  doc.rect(margin, netY, pageWidth - margin * 2, 44, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(11, 19, 43);
  doc.text(`Net payable: ${money(slip.netPayable)}`, margin + 12, netY + 18);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(90, 90, 90);
  doc.text(slip.netPayableWords || '', margin + 12, netY + 33, { maxWidth: pageWidth - margin * 2 - 24 });

  const footerY = netY + 72;
  doc.setFontSize(8);
  doc.setTextColor(140, 140, 140);
  doc.text('This is a system-generated payslip and does not require a signature.', pageWidth / 2, footerY, { align: 'center' });
  doc.text(`${company.phone}  |  ${company.email}  |  ${company.website}`, pageWidth / 2, footerY + 12, { align: 'center' });

  return doc;
};

/** Builds and downloads the payslip PDF for one person/month. */
export const downloadPayslip = async (slip, company) => {
  const doc = await buildPayslipPdf(slip, company);
  const employee = slip.user || {};
  const namePart = `${employee.firstName || ''}_${employee.lastName || ''}`.replace(/\s+/g, '') || 'Payslip';
  doc.save(`${namePart}_${MONTH_NAMES[slip.month - 1]}_${slip.year}.pdf`);
};

export default downloadPayslip;
