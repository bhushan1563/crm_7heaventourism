import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const h = vi.hoisted(() => ({ user: { _id: 'u1', firstName: 'Asha', lastName: 'Rao', role: 'Sales' }, showToast: vi.fn() }));
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: h.user }) }));
vi.mock('../../context/ToastContext', () => ({ useToast: () => ({ showToast: h.showToast }) }));
vi.mock('../../services/api', () => ({ getErrorMessage: (e, fallback) => e?.message || fallback, default: {} }));
vi.mock('../../services/hrService', () => ({
  default: { listEmployees: vi.fn(), listPayslips: vi.fn(), generatePayslip: vi.fn(), emailPayslip: vi.fn(), getPayslipForm: vi.fn() }
}));
vi.mock('../../utils/payslipPdf', () => ({ downloadPayslip: vi.fn().mockResolvedValue(undefined) }));

import hrService from '../../services/hrService';
import { downloadPayslip } from '../../utils/payslipPdf';
import PayrollPage from './PayrollPage';

const show = () => render(<MemoryRouter><PayrollPage /></MemoryRouter>);

const slip = {
  _id: 'p1', month: 12, year: 2026, earnings: { basicDA: 20000, hra: 5000, cca: 0, otherAllowances: 0 },
  contributions: { pfEmployee: 1800, pfEmployer: 1800, esi: 0 }, deductions: { professionalTax: 200, incomeTax: 0, otherDeductions: 0 },
  grossEarnings: 25000, totalDeductions: 2000, netPayable: 23000, netPayableWords: 'Twenty Three Thousand Rupees Only', emailedAt: null
};

beforeEach(() => {
  for (const fn of Object.values(hrService)) fn.mockReset();
  h.showToast.mockReset();
  downloadPayslip.mockReset().mockResolvedValue(undefined);
});
afterEach(cleanup);

describe('an employee', () => {
  it('sees their own payslip history with no email button', async () => {
    h.user = { _id: 'u1', firstName: 'Asha', lastName: 'Rao', role: 'Sales' };
    hrService.listPayslips.mockResolvedValue({ success: true, data: [slip] });
    show();
    expect((await screen.findAllByText('December 2026')).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /email payslip/i })).not.toBeInTheDocument();
  });

  it('can download their payslip as a PDF', async () => {
    h.user = { _id: 'u1', firstName: 'Asha', lastName: 'Rao', role: 'Sales' };
    hrService.listPayslips.mockResolvedValue({ success: true, data: [slip] });
    show();
    await userEvent.click(await screen.findByRole('button', { name: /download pdf/i }));
    await waitFor(() => expect(downloadPayslip).toHaveBeenCalled());
    expect(downloadPayslip.mock.calls[0][0]).toEqual(slip);
  });
});

describe('the payslip shown in the app is the same page as the PDF', () => {
  it('shows the company letterhead from HR Settings, the employee, both tables and the net payable in words', async () => {
    h.user = { _id: 'u1', firstName: 'Asha', lastName: 'Rao', role: 'Sales' };
    const full = { ...slip, generatedAt: '2026-12-05T07:00:00Z', generatedByName: 'Meera Admin', user: { firstName: 'Asha', lastName: 'Rao', employeeId: 'EMP-4F2A91', role: 'Sales', email: 'asha@x.com', department: { name: 'Operations' } } };
    hrService.listPayslips.mockResolvedValue({ success: true, data: [full], company: { name: 'Seven Heaven Holidays', tagline: 'Journeys', address: 'Alkapuri, Vadodara', phone: '+91 99999 11111', email: 'hr@example.com', website: 'example.com' }, footerNote: 'Computer generated.' });
    show();
    await screen.findAllByText('December 2026');
    expect(screen.getByText('Seven Heaven Holidays')).toBeInTheDocument();
    expect(screen.getByText('PAYSLIP')).toBeInTheDocument();
    expect(screen.getByText('Asha Rao')).toBeInTheDocument();
    expect(screen.getByText('EMP-4F2A91')).toBeInTheDocument();
    expect(screen.getByText('Operations')).toBeInTheDocument();
    expect(screen.getByText('Gross earnings')).toBeInTheDocument();
    expect(screen.getByText('Total deductions')).toBeInTheDocument();
    expect(screen.getByText('Twenty Three Thousand Rupees Only')).toBeInTheDocument();
    expect(screen.getByText('Computer generated.')).toBeInTheDocument();
    expect(screen.getByText(/Generated on 5 December 2026 by Meera Admin/)).toBeInTheDocument();
  });

  it('falls back to the default letterhead when none is sent', async () => {
    h.user = { _id: 'u1', firstName: 'Asha', lastName: 'Rao', role: 'Sales' };
    hrService.listPayslips.mockResolvedValue({ success: true, data: [slip] });
    show();
    await screen.findAllByText('December 2026');
    expect(screen.getByText('7HEAVEN TOURISM')).toBeInTheDocument();
  });
});

describe('an Admin', () => {
  beforeEach(() => {
    h.user = { _id: 'admin1', firstName: 'Admin', lastName: 'User', role: 'Admin' };
    hrService.listEmployees.mockResolvedValue({ success: true, data: [{ _id: 'u1', firstName: 'Asha', lastName: 'Rao' }] });
    hrService.listPayslips.mockResolvedValue({ success: true, data: [] });
    hrService.getPayslipForm.mockResolvedValue({
      success: true,
      data: {
        components: [
          { key: 'basicDA', label: 'Basic Salary', kind: 'earning', defaultAmount: 30000 },
          { key: 'c_conveyance', label: 'Conveyance Allowance', kind: 'earning', defaultAmount: 1600 },
          { key: 'pfEmployee', label: 'Provident Fund', kind: 'deduction', defaultAmount: 3600 },
          { key: 'c_gratuity', label: 'Gratuity (employer)', kind: 'employer', defaultAmount: 1500 }
        ],
        latest: null
      }
    });
  });

  it('generates a payslip for the chosen employee', async () => {
    hrService.generatePayslip.mockResolvedValue({ success: true, data: slip });
    show();
    await userEvent.selectOptions(await screen.findByLabelText('Employee'), 'u1');
    await userEvent.click(screen.getByRole('button', { name: /generate payslip/i }));
    await waitFor(() => expect(hrService.generatePayslip).toHaveBeenCalledWith(expect.objectContaining({ userId: 'u1' })));
  });

  it('starts the form from the company\'s own lines (any names, any kinds) with their default amounts, and shows the live net', async () => {
    show();
    expect(await screen.findByLabelText('Conveyance Allowance')).toHaveValue(1600);
    expect(screen.getByLabelText('Basic Salary')).toHaveValue(30000);
    expect(screen.getByLabelText('Provident Fund')).toHaveValue(3600);
    expect(screen.getByLabelText('Gratuity (employer)')).toHaveValue(1500);
    expect(screen.getByText(/Net payable ₹28,000/)).toBeInTheDocument(); // 30000 + 1600 - 3600; the employer line is not deducted
  });

  it('starts from the employee\'s latest payslip when they have one', async () => {
    hrService.getPayslipForm.mockResolvedValue({ success: true, data: { components: [], latest: { month: 11, year: 2026, lines: [{ key: 'basicDA', label: 'Basic Salary', kind: 'earning', amount: 42000 }, { key: 'c_bonus', label: 'Diwali Bonus', kind: 'earning', amount: 5000 }] } } });
    show();
    await userEvent.selectOptions(await screen.findByLabelText('Employee'), 'u1');
    expect(await screen.findByLabelText('Diwali Bonus')).toHaveValue(5000);
    expect(screen.getByText(/Started from their November 2026 payslip/)).toBeInTheDocument();
  });

  it('lets the Admin change amounts, remove a line, and add a new one for just this payslip - then sends exactly those lines', async () => {
    hrService.generatePayslip.mockResolvedValue({ success: true, data: slip });
    show();
    await userEvent.selectOptions(await screen.findByLabelText('Employee'), 'u1');
    await userEvent.clear(await screen.findByLabelText('Basic Salary'));
    await userEvent.type(screen.getByLabelText('Basic Salary'), '45000');
    await userEvent.click(screen.getByRole('button', { name: 'Remove Conveyance Allowance' }));
    await userEvent.click(screen.getByRole('button', { name: /Add an earning/ }));
    const fresh = screen.getByLabelText('Name of line (new)');
    await userEvent.type(fresh, 'Festival Bonus');
    await userEvent.type(screen.getByLabelText('Festival Bonus'), '5000');
    await userEvent.click(screen.getByRole('button', { name: /Add a deduction/ }));
    await userEvent.type(screen.getByLabelText('Name of line (new)'), 'Loan recovery');
    await userEvent.type(screen.getByLabelText('Loan recovery'), '2000');
    expect(screen.getByText(/Net payable ₹44,400/)).toBeInTheDocument(); // 45000 + 5000 - 3600 - 2000
    await userEvent.click(screen.getByRole('button', { name: /generate payslip/i }));
    await waitFor(() => expect(hrService.generatePayslip).toHaveBeenCalled());
    const sent = hrService.generatePayslip.mock.calls[0][0];
    expect(sent.userId).toBe('u1');
    expect(sent.lines).toEqual(expect.arrayContaining([
      { key: 'basicDA', label: 'Basic Salary', kind: 'earning', amount: 45000 },
      { key: 'pfEmployee', label: 'Provident Fund', kind: 'deduction', amount: 3600 },
      { key: 'c_gratuity', label: 'Gratuity (employer)', kind: 'employer', amount: 1500 },
      { label: 'Festival Bonus', kind: 'earning', amount: 5000 },
      { label: 'Loan recovery', kind: 'deduction', amount: 2000 }
    ]));
    expect(sent.lines.find((l) => l.label === 'Conveyance Allowance')).toBeUndefined();
    expect(sent.lines).toHaveLength(5);
  });

  it('a payslip with many lines still renders every one of them on the page', async () => {
    const many = { ...slip, lines: [...Array.from({ length: 9 }, (_, i) => ({ key: `e${i}`, label: `Earning ${i + 1}`, kind: 'earning', amount: 1000 })), ...Array.from({ length: 8 }, (_, i) => ({ key: `d${i}`, label: `Deduction ${i + 1}`, kind: 'deduction', amount: 100 }))], grossEarnings: 9000, totalDeductions: 800, netPayable: 8200 };
    hrService.listPayslips.mockResolvedValue({ success: true, data: [many] });
    show();
    await userEvent.selectOptions(await screen.findByLabelText('Employee'), 'u1');
    expect(await screen.findByText('Earning 9')).toBeInTheDocument();
    expect(screen.getByText('Deduction 8')).toBeInTheDocument();
    expect(document.querySelector('.ps-page').className).toMatch(/ps-lv[1-6]/); // tighter rows for the longer list
  });

  it('can email a generated payslip', async () => {
    hrService.listPayslips.mockResolvedValue({ success: true, data: [slip] });
    hrService.emailPayslip.mockResolvedValue({ success: true, message: 'Payslip emailed.' });
    show();
    await userEvent.selectOptions(await screen.findByLabelText('Employee'), 'u1');
    await userEvent.click(await screen.findByRole('button', { name: /email payslip/i }));
    await waitFor(() => expect(hrService.emailPayslip).toHaveBeenCalledWith('p1'));
  });
});
