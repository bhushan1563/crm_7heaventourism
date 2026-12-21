import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const h = vi.hoisted(() => ({ showToast: vi.fn() }));
vi.mock('../../../context/ToastContext', () => ({ useToast: () => ({ showToast: h.showToast }) }));
vi.mock('../../../context/AuthContext', () => ({ useAuth: () => ({ user: { firstName: 'Meera', lastName: 'Admin' } }) }));
vi.mock('../../../services/api', () => ({ getErrorMessage: (e, f) => e?.message || f, default: {} }));
vi.mock('../../../services/hrService', () => ({ default: { getHrSettings: vi.fn(), updateHrSettings: vi.fn() } }));

import hrService from '../../../services/hrService';
import PayslipSettingsPanel from './PayslipSettingsPanel';

const settings = { payslipDrawDay: 7, payslip: { company: { name: '7HEAVEN TOURISM', tagline: 'Travel with the Trust', address: 'Vadodara', phone: '+91 1', email: 'a@b.co', website: 'w.in' }, footerNote: 'Computer generated.', autoGenerate: true, autoEmail: true, defaultStructure: { enabled: false, earnings: {}, contributions: {}, deductions: {} } } };

beforeEach(() => { vi.clearAllMocks(); hrService.getHrSettings.mockResolvedValue({ success: true, data: settings }); hrService.updateHrSettings.mockResolvedValue({ success: true }); });
afterEach(cleanup);

const open = async () => { render(<PayslipSettingsPanel />); await screen.findByLabelText('Company name'); };

describe('payslip settings', () => {
  it('shows the saved letterhead and a live preview that follows what is typed', async () => {
    await open();
    expect(screen.getByLabelText('Company name')).toHaveValue('7HEAVEN TOURISM');
    expect(screen.getByText('PAYSLIP')).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText('Company name'));
    await userEvent.type(screen.getByLabelText('Company name'), 'Seven Heaven Holidays');
    expect(screen.getAllByText('Seven Heaven Holidays').length).toBeGreaterThan(0); // in the preview page
    await userEvent.type(screen.getByLabelText('Basic + DA'), '40000');
    expect(screen.getAllByText('₹40,000').length).toBeGreaterThan(0);
  });

  it('saves the letterhead, the switches and the default structure', async () => {
    await open();
    await userEvent.click(screen.getByRole('checkbox', { name: /Also make a payslip/i }));
    await userEvent.type(screen.getByLabelText('Basic + DA'), '30000');
    await userEvent.type(screen.getByLabelText('HRA'), '12000');
    await userEvent.click(screen.getByRole('button', { name: /Save payslip settings/i }));
    await waitFor(() => expect(hrService.updateHrSettings).toHaveBeenCalled());
    const sent = hrService.updateHrSettings.mock.calls[0][0].payslip;
    expect(sent.company.name).toBe('7HEAVEN TOURISM');
    expect(sent.defaultStructure.enabled).toBe(true);
    expect(sent.defaultStructure.earnings).toEqual({ basicDA: 30000, hra: 12000, cca: 0, otherAllowances: 0 });
    expect(sent.autoGenerate).toBe(true);
    expect(h.showToast).toHaveBeenCalledWith('Payslip settings saved.', 'success');
  });

  it('refuses silly figures before saving, with the reason', async () => {
    await open();
    await userEvent.type(screen.getByLabelText('Basic + DA'), '1000');
    await userEvent.type(screen.getByLabelText('PF (employee)'), '58866699880');
    expect(await screen.findByRole('alert')).toHaveTextContent(/too large/);
    await userEvent.click(screen.getByRole('button', { name: /Save payslip settings/i }));
    expect(hrService.updateHrSettings).not.toHaveBeenCalled();
  });

  it('can switch automatic generation and emailing off', async () => {
    await open();
    await userEvent.click(screen.getByRole('checkbox', { name: /Make each month's payslip automatically/i }));
    await userEvent.click(screen.getByRole('checkbox', { name: /Email each payslip/i }));
    await userEvent.click(screen.getByRole('button', { name: /Save payslip settings/i }));
    await waitFor(() => expect(hrService.updateHrSettings).toHaveBeenCalled());
    const sent = hrService.updateHrSettings.mock.calls[0][0].payslip;
    expect(sent.autoGenerate).toBe(false);
    expect(sent.autoEmail).toBe(false);
  });
});
