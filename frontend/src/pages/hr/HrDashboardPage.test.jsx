import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('../../services/hrService', () => ({
  default: {
    getMyAttendance: vi.fn(),
    getMyLeave: vi.fn(),
    listEmployees: vi.fn(),
    getAttendanceReport: vi.fn(),
    listAllTasks: vi.fn(),
    listThreads: vi.fn(),
    getLeaveForApproval: vi.fn(),
    listAnnouncements: vi.fn(),
    listPendingOnboarding: vi.fn(),
    getTeamHrReport: vi.fn(),
    getTodayAttendance: vi.fn(),
    checkIn: vi.fn(),
    checkOut: vi.fn()
  }
}));
vi.mock('../../context/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }));

import hrService from '../../services/hrService';
import HrDashboardPage from './HrDashboardPage';

const show = (me) => render(<MemoryRouter><HrDashboardPage me={me} /></MemoryRouter>);

beforeEach(() => {
  for (const fn of Object.values(hrService)) fn.mockReset();
  hrService.getTeamHrReport.mockResolvedValue({ success: true, data: { dailyTrend: [] } });
  hrService.getTodayAttendance.mockResolvedValue({ success: true, data: null });
});
afterEach(cleanup);

describe('the HR dashboard', () => {
  it("shows the employee ID and this month's summary", async () => {
    hrService.getMyAttendance.mockResolvedValue({ success: true, data: [{ _id: 'a1', date: '2026-12-01', status: 'present' }, { _id: 'a2', date: '2026-12-02', status: 'half_day' }] });
    hrService.getMyLeave.mockResolvedValue({ success: true, data: [] });
    show({ employeeId: 'EMP-ABC123' });
    expect(await screen.findByText('EMP-ABC123')).toBeInTheDocument();
    expect(await screen.findByText('1 day present')).toBeInTheDocument();
  });

  it('lets an employee check in right from the dashboard, not just from the Attendance page', async () => {
    hrService.getMyAttendance.mockResolvedValue({ success: true, data: [] });
    hrService.getMyLeave.mockResolvedValue({ success: true, data: [] });
    show({ employeeId: 'EMP-ABC123' });
    expect(await screen.findByRole('button', { name: /check in/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /check out/i })).toBeDisabled();
  });

  it('shows pending leave requests and recent activity', async () => {
    hrService.getMyAttendance.mockResolvedValue({ success: true, data: [] });
    hrService.getMyLeave.mockResolvedValue({ success: true, data: [{ _id: 'l1', fromDate: '2026-12-10', status: 'pending' }] });
    show({ employeeId: 'EMP-ABC123' });
    expect(await screen.findByText('1 pending request')).toBeInTheDocument();
    expect(screen.getByText('Leave request pending')).toBeInTheDocument();
  });

  it('shows an Admin a team-wide overview instead of their own stats', async () => {
    hrService.listEmployees.mockResolvedValue({ success: true, data: [{ _id: 'e1', firstName: 'Ankit', lastName: 'Patel', hrStatus: 'verified' }, { _id: 'e2', firstName: 'Sneha', lastName: 'Patil', hrStatus: 'verified' }] });
    hrService.getAttendanceReport.mockResolvedValue({ success: true, data: [{ _id: 'a1', user: { _id: 'e1' }, status: 'present', checkIn: { time: '2026-12-20T03:42:00.000Z' } }] });
    hrService.listAllTasks.mockResolvedValue({ success: true, data: [{ _id: 't1', status: 'pending' }] });
    hrService.listThreads.mockResolvedValue({ success: true, data: [{ _id: 'th1', unreadCount: 3 }] });
    hrService.getLeaveForApproval.mockResolvedValue({ success: true, data: [] });
    hrService.listAnnouncements.mockResolvedValue({ success: true, data: [] });
    hrService.listPendingOnboarding.mockResolvedValue({ success: true, data: [] });
    show({ role: 'Admin', firstName: 'Admin' });
    expect(await screen.findByText('Total Employees')).toBeInTheDocument();
    expect(screen.getAllByText('2').length).toBeGreaterThan(0);
    expect(screen.getByText('3')).toBeInTheDocument(); // new messages
  });

  it("never shows an Admin account itself as present/absent/on-leave - Admins don't punch in", async () => {
    hrService.listEmployees.mockResolvedValue({
      success: true,
      data: [{ _id: 'admin1', firstName: 'Admin', lastName: 'User', role: 'Admin' }, { _id: 'e1', firstName: 'Ankit', lastName: 'Patel', role: 'Sales', hrStatus: 'verified' }]
    });
    hrService.getAttendanceReport.mockResolvedValue({ success: true, data: [{ _id: 'a1', user: { _id: 'e1' }, status: 'present', checkIn: { time: '2026-12-20T03:42:00.000Z' } }] });
    hrService.listAllTasks.mockResolvedValue({ success: true, data: [] });
    hrService.listThreads.mockResolvedValue({ success: true, data: [] });
    hrService.getLeaveForApproval.mockResolvedValue({ success: true, data: [] });
    hrService.listAnnouncements.mockResolvedValue({ success: true, data: [] });
    hrService.listPendingOnboarding.mockResolvedValue({ success: true, data: [] });
    show({ role: 'Admin', firstName: 'Admin' });
    await screen.findByText('Total Employees');
    expect(screen.getByText('Ankit Patel')).toBeInTheDocument();
    expect(screen.queryByText('Admin User')).not.toBeInTheDocument();
    expect(screen.getByText('100% of team')).toBeInTheDocument(); // Ankit present, Admin not counted in the denominator
  });

  it('fills the Upcoming panel with recent announcements when there is no pending leave', async () => {
    hrService.listEmployees.mockResolvedValue({ success: true, data: [] });
    hrService.getAttendanceReport.mockResolvedValue({ success: true, data: [] });
    hrService.listAllTasks.mockResolvedValue({ success: true, data: [] });
    hrService.listThreads.mockResolvedValue({ success: true, data: [] });
    hrService.getLeaveForApproval.mockResolvedValue({ success: true, data: [] });
    hrService.listPendingOnboarding.mockResolvedValue({ success: true, data: [] });
    hrService.listAnnouncements.mockResolvedValue({ success: true, data: [{ _id: 'an1', title: 'Office closed Friday', createdAt: '2026-12-19T10:00:00.000Z' }] });
    show({ role: 'Admin', firstName: 'Admin' });
    expect(await screen.findByText('Office closed Friday')).toBeInTheDocument();
    expect(screen.queryByText('Nothing upcoming')).not.toBeInTheDocument();
  });

  it('shows a retry option instead of spinning forever when a transient failure hits an employee', async () => {
    hrService.getMyAttendance.mockRejectedValueOnce(new Error('Network Error'));
    hrService.getMyLeave.mockResolvedValue({ success: true, data: [] });
    show({ employeeId: 'EMP-ABC123' });
    expect(await screen.findByText('Could not load the HR dashboard')).toBeInTheDocument();

    hrService.getMyAttendance.mockResolvedValue({ success: true, data: [] });
    await userEvent.click(screen.getByRole('button', { name: /try again/i }));
    await waitFor(() => expect(screen.queryByText('Could not load the HR dashboard')).not.toBeInTheDocument());
    expect(await screen.findByText('EMP-ABC123')).toBeInTheDocument();
  });

  it('shows a retry option instead of spinning forever when a transient failure hits an Admin', async () => {
    hrService.listEmployees.mockRejectedValueOnce(new Error('Network Error'));
    hrService.getAttendanceReport.mockResolvedValue({ success: true, data: [] });
    hrService.listAllTasks.mockResolvedValue({ success: true, data: [] });
    hrService.listThreads.mockResolvedValue({ success: true, data: [] });
    hrService.getLeaveForApproval.mockResolvedValue({ success: true, data: [] });
    hrService.listAnnouncements.mockResolvedValue({ success: true, data: [] });
    hrService.listPendingOnboarding.mockResolvedValue({ success: true, data: [] });
    show({ role: 'Admin', firstName: 'Admin' });
    expect(await screen.findByText('Could not load the HR dashboard')).toBeInTheDocument();

    hrService.listEmployees.mockResolvedValue({ success: true, data: [] });
    await userEvent.click(screen.getByRole('button', { name: /try again/i }));
    await waitFor(() => expect(screen.queryByText('Could not load the HR dashboard')).not.toBeInTheDocument());
    expect(await screen.findByText('Total Employees')).toBeInTheDocument();
  });
});
