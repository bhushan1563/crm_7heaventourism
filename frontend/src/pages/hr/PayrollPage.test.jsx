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
    expect(await screen.findByText('December 2026')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /email payslip/i })).not.toBeInTheDocument();
  });

  it('can download their payslip as a PDF', async () => {
    h.user = { _id: 'u1', firstName: 'Asha', lastName: 'Rao', role: 'Sales' };
    hrService.listPayslips.mockResolvedValue({ success: true, data: [slip] });
    show();
    await userEvent.click(await screen.findByRole('button', { name: /download pdf/i }));
    await waitFor(() => expect(downloadPayslip).toHaveBeenCalledWith(slip));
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
