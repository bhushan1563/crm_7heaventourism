import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const h = vi.hoisted(() => ({ user: { _id: 'u1', firstName: 'Asha', lastName: 'Rao', role: 'Sales' }, showToast: vi.fn() }));
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: h.user }) }));
vi.mock('../../context/ToastContext', () => ({ useToast: () => ({ showToast: h.showToast }) }));
vi.mock('../../services/api', () => ({ getErrorMessage: (e, fallback) => e?.message || fallback, default: {} }));
vi.mock('../../utils/geolocation', () => ({ currentLocationIfEnabled: vi.fn().mockResolvedValue(null) }));
vi.mock('../../services/hrService', () => ({
  default: { getTodayAttendance: vi.fn(), checkIn: vi.fn(), checkOut: vi.fn(), getMyAttendance: vi.fn(), getAttendanceReport: vi.fn(), correctAttendance: vi.fn() }
}));

import hrService from '../../services/hrService';
import AttendancePage from './AttendancePage';

const show = () => render(<MemoryRouter><AttendancePage /></MemoryRouter>);

beforeEach(() => {
  for (const fn of Object.values(hrService)) fn.mockReset();
  h.showToast.mockReset();
  h.user = { _id: 'u1', firstName: 'Asha', lastName: 'Rao', role: 'Sales' };
  hrService.getTodayAttendance.mockResolvedValue({ success: true, data: null });
  hrService.getMyAttendance.mockResolvedValue({ success: true, data: [] });
});
afterEach(cleanup);

describe('an employee', () => {
  it('can check in, and the check-in button then disables', async () => {
    hrService.checkIn.mockResolvedValue({ success: true, message: 'Checked in.', data: { checkIn: { time: '2026-12-20T04:00:00Z' }, checkOut: { time: null } } });
    show();
    expect(await screen.findByText(/You have not checked in yet today/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /check in/i }));
    await waitFor(() => expect(hrService.checkIn).toHaveBeenCalled());
    expect(await screen.findByRole('button', { name: /^check in$/i })).toBeDisabled();
  });

  it('cannot check out before checking in', async () => {
    show();
    await screen.findByText(/You have not checked in yet today/);
    expect(screen.getByRole('button', { name: /check out/i })).toBeDisabled();
  });

  it('shows its own attendance calendar and can switch to the table view', async () => {
    hrService.getMyAttendance.mockResolvedValue({
      success: true,
      data: [{ _id: 'a1', date: '2026-12-15', status: 'present', checkIn: { time: '2026-12-15T04:00:00Z' }, checkOut: { time: '2026-12-15T12:00:00Z' } }]
    });
    show();
    expect(await screen.findByText('Present')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /table/i }));
    expect(await screen.findByRole('table')).toBeInTheDocument();
  });

  it('has no admin report section', async () => {
    show();
    await screen.findByText(/You have not checked in yet today/);
    expect(screen.queryByText('Team attendance report')).not.toBeInTheDocument();
  });
});

describe('an Admin', () => {
  beforeEach(() => {
    h.user = { _id: 'admin1', firstName: 'Admin', lastName: 'User', role: 'Admin' };
  });

  it('sees the team report instead of a check-in form, and can correct a record', async () => {
    hrService.getAttendanceReport.mockResolvedValue({
      success: true,
      data: [{ _id: 'r1', date: '2026-12-15', status: 'present', user: { firstName: 'Asha', lastName: 'Rao' }, checkIn: { time: '2026-12-15T04:00:00Z' }, checkOut: { time: null } }]
    });
    hrService.correctAttendance.mockResolvedValue({ success: true, data: { _id: 'r1', date: '2026-12-15', status: 'half_day', user: { firstName: 'Asha', lastName: 'Rao' }, checkIn: { time: '2026-12-15T04:00:00Z' }, checkOut: { time: null } } });
    show();
    expect(await screen.findByText('Team attendance report')).toBeInTheDocument();
    expect(screen.queryByText(/You have not checked in yet today/)).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /correct/i }));
    await userEvent.selectOptions(screen.getByLabelText('Status'), 'half_day');
    await userEvent.click(screen.getByRole('button', { name: /save/i }));
    await waitFor(() => expect(hrService.correctAttendance).toHaveBeenCalledWith('r1', expect.objectContaining({ status: 'half_day' })));
  });

  it('flags a late check-in on the team report', async () => {
    hrService.getAttendanceReport.mockResolvedValue({
      success: true,
      data: [{ _id: 'r2', date: '2026-12-15', status: 'present', user: { firstName: 'Asha', lastName: 'Rao' }, checkIn: { time: '2026-12-15T06:00:00Z' }, checkOut: { time: null }, isLate: true }]
    });
    show();
    expect(await screen.findByText('Late')).toBeInTheDocument();
  });
});
