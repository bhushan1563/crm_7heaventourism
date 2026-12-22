import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const h = vi.hoisted(() => ({ user: { _id: 'u1', firstName: 'Asha', lastName: 'Rao', role: 'Sales' }, showToast: vi.fn() }));
const sock = vi.hoisted(() => ({ handlers: {} }));
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: h.user, token: 'tok' }) }));
vi.mock('../../services/socket', () => ({ getSocket: async () => ({ on: (n, f) => { sock.handlers[n] = f; }, off: () => {} }) }));
vi.mock('../../context/ToastContext', () => ({ useToast: () => ({ showToast: h.showToast }) }));
vi.mock('../../services/api', () => ({ getErrorMessage: (e, fallback) => e?.message || fallback, default: {} }));
vi.mock('../../utils/geolocation', () => ({ currentLocationIfEnabled: vi.fn().mockResolvedValue(null) }));
vi.mock('../../services/hrService', () => ({
  default: { getTodayAttendance: vi.fn(), checkIn: vi.fn(), checkOut: vi.fn(), getMyAttendance: vi.fn(), getAttendanceReport: vi.fn(), correctAttendance: vi.fn(), deleteAttendance: vi.fn(), getLoginActivity: vi.fn(), getMyLeave: vi.fn() }
}));

import hrService from '../../services/hrService';
import AttendancePage from './AttendancePage';

const show = () => render(<MemoryRouter><AttendancePage /></MemoryRouter>);

beforeEach(() => {
  for (const fn of Object.values(hrService)) fn.mockReset();
  hrService.getLoginActivity.mockResolvedValue({ success: true, data: [] });
  h.showToast.mockReset();
  h.user = { _id: 'u1', firstName: 'Asha', lastName: 'Rao', role: 'Sales' };
  hrService.getTodayAttendance.mockResolvedValue({ success: true, data: null });
  hrService.getMyAttendance.mockResolvedValue({ success: true, data: [] });
  hrService.getMyLeave.mockResolvedValue({ success: true, data: [] });
  sock.handlers = {};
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
      data: [{ _id: 'r2', date: '2026-12-15', status: 'present', user: { firstName: 'Asha', lastName: 'Rao' }, checkIn: { time: '2026-12-15T06:00:00Z' }, checkOut: { time: null }, isLate: true, lateByMinutes: 85 }]
    });
    show();
    expect(await screen.findByText('Late by 1h 25m')).toBeInTheDocument();
  });

  it('can delete an attendance record from the team report after confirming', async () => {
    hrService.getAttendanceReport.mockResolvedValue({
      success: true,
      data: [{ _id: 'r3', date: '2026-12-21', status: 'present', user: { firstName: 'Jitesh', lastName: 'Test' }, checkIn: { time: '2026-12-21T10:25:00Z' }, checkOut: { time: '2026-12-21T12:20:00Z' } }]
    });
    hrService.deleteAttendance.mockResolvedValue({ success: true, data: { _id: 'r3' } });
    show();
    expect(await screen.findByText('Jitesh Test')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /delete attendance for jitesh test/i }));
    expect(await screen.findByText('Delete attendance record?')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /^delete$/i }));
    await waitFor(() => expect(hrService.deleteAttendance).toHaveBeenCalledWith('r3'));
    await waitFor(() => expect(screen.queryByText('Jitesh Test')).not.toBeInTheDocument());
  });
});

describe('leave on the attendance calendar', () => {
  const month = () => new Date().toISOString().slice(0, 7);
  // a day of this month that is not a Sunday (Sundays show "Weekly off" whatever else is booked)
  const weekday = (from) => { let d = from; while (new Date(`${month()}-${String(d).padStart(2, '0')}T00:00:00Z`).getUTCDay() === 0) d += 1; return `${month()}-${String(d).padStart(2, '0')}`; };
  const leave = (over) => ({ _id: 'l1', type: 'casual', fromDate: weekday(9), toDate: weekday(9), status: 'approved', ...over });

  it('shows approved leave days as "On leave" - including days that have no attendance record yet - and pending ones as "Leave pending"', async () => {
    hrService.getMyLeave.mockResolvedValue({ success: true, data: [leave(), leave({ _id: 'l2', fromDate: weekday(20), toDate: weekday(20), status: 'pending' }), leave({ _id: 'l3', fromDate: weekday(24), toDate: weekday(24), status: 'rejected' })] });
    show();
    await waitFor(() => expect(screen.getAllByText('On leave').length).toBeGreaterThanOrEqual(1));
    expect(screen.getAllByText('Leave pending')).toHaveLength(1);
    expect(document.querySelectorAll('.hr-cal-tag.pending')).toHaveLength(1);
  });

  it('adds a newly approved leave to the calendar as soon as the decision arrives, without a refresh', async () => {
    hrService.getMyLeave.mockResolvedValueOnce({ success: true, data: [] });
    show();
    await waitFor(() => expect(sock.handlers.notification).toBeTypeOf('function'));
    expect(screen.queryByText('On leave')).not.toBeInTheDocument();
    hrService.getMyLeave.mockResolvedValue({ success: true, data: [leave({ fromDate: weekday(15), toDate: weekday(15) })] });
    await act(async () => { sock.handlers.notification({ type: 'leave_decided' }); });
    expect(await screen.findByText('On leave')).toBeInTheDocument();
  });
});
