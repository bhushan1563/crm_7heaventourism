import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const h = vi.hoisted(() => ({ user: { _id: 'admin1', firstName: 'Admin', lastName: 'User', role: 'Admin' }, showToast: vi.fn() }));
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: h.user }) }));
vi.mock('../../context/ToastContext', () => ({ useToast: () => ({ showToast: h.showToast }) }));
vi.mock('../../services/api', () => ({ getErrorMessage: (e, fallback) => e?.message || fallback, default: {} }));
vi.mock('../../services/hrService', () => ({
  default: { getHrSettings: vi.fn(), updateHrSettings: vi.fn(), sendTestEmail: vi.fn() }
}));

import hrService from '../../services/hrService';
import HrSettingsPage from './HrSettingsPage';

const show = () => render(<MemoryRouter><HrSettingsPage /></MemoryRouter>);

const settings = {
  weeklyOffDays: [0], shiftStart: '09:30', shiftEnd: '18:30', lateGraceMinutes: 15, payslipDrawDay: 5,
  locationTrackingEnabled: true,
  smtp: { host: '', port: 587, secure: false, user: '', fromAddress: '', fromName: '7Heaven Tourism' }
};

beforeEach(() => {
  for (const fn of Object.values(hrService)) fn.mockReset();
  h.showToast.mockReset();
  h.user = { _id: 'admin1', firstName: 'Admin', lastName: 'User', role: 'Admin' };
  hrService.getHrSettings.mockResolvedValue({ success: true, data: settings });
});
afterEach(cleanup);

describe('an Admin', () => {
  it('loads and saves HR settings', async () => {
    hrService.updateHrSettings.mockResolvedValue({ success: true, data: settings });
    show();
    expect(await screen.findByLabelText('Shift start')).toHaveValue('09:30');
    await userEvent.click(screen.getByRole('button', { name: /save settings/i }));
    await waitFor(() => expect(hrService.updateHrSettings).toHaveBeenCalled());
  });

  it('sets the app address (used for links in emails), including with one click for this site', async () => {
    hrService.updateHrSettings.mockResolvedValue({ success: true, data: settings });
    show();
    const input = await screen.findByLabelText('App address');
    await userEvent.type(input, 'crm.example.in');
    await userEvent.click(screen.getByRole('button', { name: /save settings/i }));
    await waitFor(() => expect(hrService.updateHrSettings).toHaveBeenCalledWith(expect.objectContaining({ appUrl: 'crm.example.in' })));
    await userEvent.click(screen.getByRole('button', { name: /Use this site's address/ }));
    expect(input).toHaveValue(window.location.origin);
  });

  it('fills the Gmail or Outlook email server in one click, and says whether email is set up', async () => {
    show();
    expect(await screen.findByText('Not set up yet')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Use Gmail' }));
    expect(screen.getByLabelText('Host')).toHaveValue('smtp.gmail.com');
    expect(screen.getByLabelText('Port')).toHaveValue(587);
    expect(screen.getByText('How to set up Gmail (App password)')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Use Outlook/ }));
    expect(screen.getByLabelText('Host')).toHaveValue('smtp.office365.com');
    await userEvent.type(screen.getByLabelText('From address'), 'hr@example.com');
    expect(screen.getByText('Set up')).toBeInTheDocument();
  });

  it('can turn location tracking off, so the browser is never asked for a location at all', async () => {
    hrService.updateHrSettings.mockResolvedValue({ success: true, data: { ...settings, locationTrackingEnabled: false } });
    show();
    const toggle = await screen.findByRole('checkbox', { name: /capture location on login, logout/i });
    expect(toggle).toBeChecked();
    await userEvent.click(toggle);
    await userEvent.click(screen.getByRole('button', { name: /save settings/i }));
    await waitFor(() => expect(hrService.updateHrSettings).toHaveBeenCalledWith(expect.objectContaining({ locationTrackingEnabled: false })));
  });

  it('does not send a blank SMTP password, so the saved one is kept', async () => {
    hrService.updateHrSettings.mockResolvedValue({ success: true, data: settings });
    show();
    await screen.findByLabelText('Shift start');
    await userEvent.click(screen.getByRole('button', { name: /save settings/i }));
    await waitFor(() => expect(hrService.updateHrSettings).toHaveBeenCalled());
    const payload = hrService.updateHrSettings.mock.calls[0][0];
    expect(payload.smtp.pass).toBeUndefined();
  });

  it('sends a test email and shows the result in the log', async () => {
    hrService.sendTestEmail.mockResolvedValue({
      success: true,
      message: 'Email sent.',
      data: { ...settings, smtpTestLog: [{ at: '2026-01-01T00:00:00.000Z', to: 'admin@example.com', success: true, message: 'Email sent.' }] }
    });
    show();
    await screen.findByLabelText('Shift start');
    await userEvent.click(screen.getByRole('button', { name: /send test email/i }));
    await waitFor(() => expect(hrService.sendTestEmail).toHaveBeenCalled());
    expect(h.showToast).toHaveBeenCalledWith('Email sent.', 'success');
    expect(await screen.findByText(/admin@example.com - Email sent\./)).toBeInTheDocument();
  });
});

describe('a non-admin', () => {
  it('is told the page is for administrators', async () => {
    h.user = { _id: 'u1', firstName: 'Asha', lastName: 'Rao', role: 'Sales' };
    show();
    expect(await screen.findByText(/for administrators only/)).toBeInTheDocument();
    expect(hrService.getHrSettings).not.toHaveBeenCalled();
  });
});
