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
  default: { listEmployees: vi.fn(), listPayslips: vi.fn(), generatePayslip: vi.fn(), emailPayslip: vi.fn() }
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
  });

  it('generates a payslip for the chosen employee', async () => {
    hrService.generatePayslip.mockResolvedValue({ success: true, data: slip });
    show();
    await userEvent.selectOptions(await screen.findByLabelText('Employee'), 'u1');
    await userEvent.click(screen.getByRole('button', { name: /generate payslip/i }));
    await waitFor(() => expect(hrService.generatePayslip).toHaveBeenCalledWith(expect.objectContaining({ userId: 'u1' })));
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
