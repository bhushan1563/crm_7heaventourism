import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const h = vi.hoisted(() => ({ showToast: vi.fn() }));
vi.mock('../../../context/ToastContext', () => ({ useToast: () => ({ showToast: h.showToast }) }));
vi.mock('../../../context/AuthContext', () => ({ useAuth: () => ({ user: { firstName: 'Meera', lastName: 'Admin' } }) }));
vi.mock('../../../services/api', () => ({ getErrorMessage: (e, f) => e?.message || f, default: {} }));
vi.mock('../../../services/hrService', () => ({ default: { getHrSettings: vi.fn(), updateHrSettings: vi.fn() } }));

import hrService from '../../../services/hrService';
import PayslipSettingsPanel from './PayslipSettingsPanel';

const base = { company: { name: '7HEAVEN TOURISM', tagline: 'Travel with the Trust', address: 'Vadodara', phone: '+91 1', email: 'a@b.co', website: 'w.in' }, footerNote: 'Computer generated.', autoGenerate: true, autoEmail: true, defaultStructure: { enabled: false } };
const withLines = { ...base, components: [
  { key: 'basicDA', label: 'Basic Salary', kind: 'earning', defaultAmount: 30000 },
  { key: 'hra', label: 'HRA', kind: 'earning', defaultAmount: 12000 },
  { key: 'pfEmployee', label: 'Provident Fund', kind: 'deduction', defaultAmount: 3600 },
  { key: 'pfEmployer', label: 'PF (employer)', kind: 'employer', defaultAmount: 3600 }
] };

const open = async (payslip = withLines) => {
  hrService.getHrSettings.mockResolvedValue({ success: true, data: { payslipDrawDay: 7, payslip } });
  render(<PayslipSettingsPanel />);
  await screen.findByLabelText('Company name');
};
const group = (title) => screen.getByText(title, { selector: 'legend' }).closest('fieldset');
const savedLines = () => hrService.updateHrSettings.mock.calls[0][0].payslip.components;

beforeEach(() => { vi.clearAllMocks(); hrService.updateHrSettings.mockResolvedValue({ success: true }); });
afterEach(cleanup);

describe('payslip settings: fully customizable lines', () => {
  it('shows the company\'s own lines, grouped as earnings, deductions and employer contributions', async () => {
    await open();
    expect(within(group('Earnings')).getByDisplayValue('Basic Salary')).toBeInTheDocument();
    expect(within(group('Earnings')).getByDisplayValue('HRA')).toBeInTheDocument();
    expect(within(group('Deductions')).getByDisplayValue('Provident Fund')).toBeInTheDocument();
    expect(within(group('PF & employer contributions')).getByDisplayValue('PF (employer)')).toBeInTheDocument();
  });

  it('starts from the standard ten lines until the company saves its own', async () => {
    await open(base);
    expect(within(group('Earnings')).getAllByLabelText(/Name of earning/)).toHaveLength(4);
    expect(within(group('Deductions')).getAllByLabelText(/Name of deduction/)).toHaveLength(4);
    expect(within(group('PF & employer contributions')).getAllByLabelText(/Name of employer contribution/)).toHaveLength(2);
  });

  it('adds a new line of each kind with any name, and it appears on the preview page', async () => {
    await open();
    await userEvent.click(screen.getByRole('button', { name: /Add an earning/ }));
    const names = within(group('Earnings')).getAllByLabelText(/Name of earning/);
    await userEvent.type(names[names.length - 1], 'Conveyance Allowance');
    await userEvent.type(screen.getByLabelText('Default amount for Conveyance Allowance'), '1600');
    await userEvent.click(screen.getByRole('button', { name: /Add a deduction/ }));
    const dn = within(group('Deductions')).getAllByLabelText(/Name of deduction/);
    await userEvent.type(dn[dn.length - 1], 'Loan recovery');
    expect(screen.getAllByText('Conveyance Allowance').length).toBeGreaterThan(0); // on the preview page too
    expect(screen.getAllByText('Loan recovery').length).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole('button', { name: /Save payslip settings/i }));
    await waitFor(() => expect(hrService.updateHrSettings).toHaveBeenCalled());
    const sent = savedLines();
    expect(sent.find((c) => c.label === 'Conveyance Allowance')).toEqual({ label: 'Conveyance Allowance', kind: 'earning', defaultAmount: 1600 });
    expect(sent.find((c) => c.label === 'Loan recovery').kind).toBe('deduction');
    expect(sent.find((c) => c.label === 'Basic Salary').key).toBe('basicDA'); // existing lines keep their ids
  });

  it('renames and removes any line, including the standard ones', async () => {
    await open();
    const hra = within(group('Earnings')).getByDisplayValue('HRA');
    await userEvent.clear(hra);
    await userEvent.type(hra, 'House Rent');
    await userEvent.click(screen.getByRole('button', { name: 'Remove Provident Fund' }));
    await userEvent.click(screen.getByRole('button', { name: /Save payslip settings/i }));
    await waitFor(() => expect(hrService.updateHrSettings).toHaveBeenCalled());
    const sent = savedLines();
    expect(sent.map((c) => c.label)).toEqual(['Basic Salary', 'House Rent', 'PF (employer)']);
    expect(sent[1].key).toBe('hra');
  });

  it('moves a line up and down within its own group', async () => {
    await open();
    await userEvent.click(screen.getByRole('button', { name: 'Move HRA up' }));
    await userEvent.click(screen.getByRole('button', { name: /Save payslip settings/i }));
    await waitFor(() => expect(hrService.updateHrSettings).toHaveBeenCalled());
    expect(savedLines().filter((c) => c.kind === 'earning').map((c) => c.label)).toEqual(['HRA', 'Basic Salary']);
    expect(screen.queryByRole('button', { name: 'Move HRA up' })).toBeDisabled;
  });

  it('refuses, with the reason, a payslip with no earning, an unnamed line, two lines with one name, or silly amounts', async () => {
    await open();
    await userEvent.click(screen.getByRole('button', { name: /Add an earning/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/needs a name/);

    const names = within(group('Earnings')).getAllByLabelText(/Name of earning/);
    await userEvent.type(names[names.length - 1], 'hra');
    expect(await screen.findByRole('alert')).toHaveTextContent(/two earning lines named/);

    await userEvent.click(screen.getByRole('button', { name: 'Remove hra' }));
    await userEvent.type(screen.getByLabelText('Default amount for Provident Fund'), '58866699880');
    expect(await screen.findByRole('alert')).toHaveTextContent(/too large|more than the default earnings/);
    await userEvent.click(screen.getByRole('button', { name: /Save payslip settings/i }));
    expect(hrService.updateHrSettings).not.toHaveBeenCalled();

    cleanup();
    await open();
    await userEvent.click(screen.getByRole('button', { name: 'Remove Basic Salary' }));
    await userEvent.click(screen.getByRole('button', { name: 'Remove HRA' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/at least one earning/);
  });

  it('keeps the letterhead and the automatic switches working alongside the lines', async () => {
    await open();
    await userEvent.clear(screen.getByLabelText('Company name'));
    await userEvent.type(screen.getByLabelText('Company name'), 'Seven Heaven Holidays');
    await userEvent.click(screen.getByRole('checkbox', { name: /Email each payslip/i }));
    await userEvent.click(screen.getByRole('checkbox', { name: /Also make a payslip/i }));
    await userEvent.click(screen.getByRole('button', { name: /Save payslip settings/i }));
    await waitFor(() => expect(hrService.updateHrSettings).toHaveBeenCalled());
    const sent = hrService.updateHrSettings.mock.calls[0][0].payslip;
    expect(sent.company.name).toBe('Seven Heaven Holidays');
    expect(sent.autoEmail).toBe(false);
    expect(sent.defaultStructure).toEqual({ enabled: true });
    expect(h.showToast).toHaveBeenCalledWith('Payslip settings saved.', 'success');
  });
  it('creates the PF box in one click and shows it on the preview', async () => {
    await open({ ...base, components: [{ key: 'basic', label: 'Basic', kind: 'earning', defaultAmount: 30000 }] });
    expect(screen.queryByRole('region', { name: 'Employer contributions' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /PF \(employer\)/ }));
    await userEvent.type(screen.getByLabelText('Default amount for PF (employer)'), '3600');
    expect(await screen.findByRole('region', { name: 'Employer contributions' })).toHaveTextContent('PF (employer)');
    expect(screen.getByRole('region', { name: 'Employer contributions' })).toHaveTextContent('₹3,600');
  });
});
