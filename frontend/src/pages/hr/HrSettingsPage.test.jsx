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
    await userEvent.click(screen.getByRole('button', { name: /^save settings$/i }));
    await waitFor(() => expect(hrService.updateHrSettings).toHaveBeenCalled());
  });

  it('no longer shows an App address box, but still records this site\'s address for email links', async () => {
    hrService.updateHrSettings.mockResolvedValue({ success: true, data: settings });
    show();
    await screen.findByLabelText('Shift start');
    expect(screen.queryByLabelText('App address')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /^save settings$/i }));
    await waitFor(() => expect(hrService.updateHrSettings).toHaveBeenCalledWith(expect.objectContaining({ appUrl: window.location.origin })));
  });

  it('sets up Gmail in two boxes, then saves and sends the test with one button', async () => {
    hrService.updateHrSettings.mockResolvedValue({ success: true, data: { ...settings, smtp: { ...settings.smtp, host: 'smtp.gmail.com', user: 'hr@example.com', fromAddress: 'hr@example.com', hasPassword: true } } });
    hrService.sendTestEmail.mockResolvedValue({ success: true, message: 'Email sent.', data: { ...settings, smtpTestLog: [{ at: '2026-01-01T00:00:00.000Z', to: 'admin@example.com', success: true, message: 'Email sent.' }] } });
    show();
    expect(await screen.findByText('Not set up yet')).toBeInTheDocument();
    const send = screen.getByRole('button', { name: /Save & send test email/ });
    expect(send).toBeDisabled(); // nothing to send with yet
    await userEvent.type(screen.getByLabelText('Email address'), 'hr@example.com');
    await userEvent.type(screen.getByLabelText('App password'), 'abcd efgh ijkl mnop');
    expect(send).toBeEnabled();
    await userEvent.click(send);
    await waitFor(() => expect(hrService.sendTestEmail).toHaveBeenCalled());
    // saved first (host filled from the Gmail preset, From address defaulting to the email address), then tested
    expect(hrService.updateHrSettings).toHaveBeenCalledWith({ smtp: expect.objectContaining({ host: 'smtp.gmail.com', port: 587, user: 'hr@example.com', fromAddress: 'hr@example.com', pass: 'abcd efgh ijkl mnop' }) });
    expect(hrService.updateHrSettings.mock.invocationCallOrder[0]).toBeLessThan(hrService.sendTestEmail.mock.invocationCallOrder[0]);
    expect(await screen.findByText('Email sent.')).toBeInTheDocument();
    expect(await screen.findByText('Working')).toBeInTheDocument();
  });

  it('switches to Outlook and shows the reason in plain words when the test fails', async () => {
    hrService.updateHrSettings.mockResolvedValue({ success: true, data: { ...settings, smtp: { ...settings.smtp, hasPassword: true } } });
    hrService.sendTestEmail.mockResolvedValue({ success: false, message: 'The email provider refused the username or password.', data: { ...settings, smtpTestLog: [] } });
    show();
    await screen.findByText('Not set up yet');
    await userEvent.click(screen.getByRole('radio', { name: /Outlook/ }));
    await userEvent.click(screen.getByRole('button', { name: /Server details/ }));
    expect(screen.getByLabelText('Host')).toHaveValue('smtp.office365.com');
    await userEvent.type(screen.getByLabelText('Email address'), 'hr@example.com');
    await userEvent.type(screen.getByLabelText('Password'), 'nope');
    await userEvent.click(screen.getByRole('button', { name: /Save & send test email/ }));
    expect(await screen.findByText('The email provider refused the username or password.')).toBeInTheDocument();
  });

  it('keeps a saved password: the box stays blank and no password is sent', async () => {
    hrService.getHrSettings.mockResolvedValue({ success: true, data: { ...settings, smtp: { ...settings.smtp, host: 'smtp.gmail.com', user: 'hr@example.com', hasPassword: true } } });
    hrService.updateHrSettings.mockResolvedValue({ success: true, data: { ...settings, smtp: { ...settings.smtp, host: 'smtp.gmail.com', user: 'hr@example.com', hasPassword: true } } });
    show();
    await screen.findByText('Saved, not tested');
    await userEvent.click(screen.getByRole('button', { name: 'Save only' }));
    await waitFor(() => expect(hrService.updateHrSettings).toHaveBeenCalled());
    expect(hrService.updateHrSettings.mock.calls[0][0].smtp.pass).toBeUndefined();
  });

  it('can turn location tracking off, so the browser is never asked for a location at all', async () => {
    hrService.updateHrSettings.mockResolvedValue({ success: true, data: { ...settings, locationTrackingEnabled: false } });
    show();
    const toggle = await screen.findByRole('checkbox', { name: /capture location on login, logout/i });
    expect(toggle).toBeChecked();
    await userEvent.click(toggle);
    await userEvent.click(screen.getByRole('button', { name: /^save settings$/i }));
    await waitFor(() => expect(hrService.updateHrSettings).toHaveBeenCalledWith(expect.objectContaining({ locationTrackingEnabled: false })));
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
