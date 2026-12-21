import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

const h = vi.hoisted(() => ({ user: { _id: 'u1', firstName: 'Asha', lastName: 'Rao', role: 'Sales' } }));
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: h.user, can: () => true }) }));
vi.mock('../../context/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock('../../services/api', () => ({ getErrorMessage: (e, fallback) => e?.message || fallback, default: {} }));
vi.mock('../../services/hrService', () => ({
  default: { getMyHrReport: vi.fn(), getTeamHrReport: vi.fn(), listDepartments: vi.fn() }
}));

import hrService from '../../services/hrService';
import HrReportsPage from './HrReportsPage';

const show = () => render(<MemoryRouter><HrReportsPage /></MemoryRouter>);

beforeEach(() => {
  for (const fn of Object.values(hrService)) fn.mockReset();
  hrService.getMyHrReport.mockResolvedValue({ success: true, data: { attendance: { present: 10 }, leave: { approved: 1 }, latestPayslip: null } });
});
afterEach(cleanup);

describe('an employee', () => {
  it('sees their own summary but no team summary', async () => {
    h.user = { _id: 'u1', firstName: 'Asha', lastName: 'Rao', role: 'Sales' };
    show();
    expect(await screen.findByText('My summary')).toBeInTheDocument();
    expect(screen.queryByText('Team summary')).not.toBeInTheDocument();
  });

  it('colors each status chip instead of showing plain text', async () => {
    h.user = { _id: 'u1', firstName: 'Asha', lastName: 'Rao', role: 'Sales' };
    show();
    const chip = await screen.findByText('Present: 10');
    expect(chip.style.background).not.toBe('');
    expect(chip.style.color).not.toBe('');
  });

  it('shows KPI tiles for its own attendance rate and latest payslip', async () => {
    h.user = { _id: 'u1', firstName: 'Asha', lastName: 'Rao', role: 'Sales' };
    hrService.getMyHrReport.mockResolvedValue({
      success: true,
      data: { attendance: { present: 8, absent: 2 }, leave: { approved: 1 }, latestPayslip: { month: 12, year: 2026, netPayable: 45000 } }
    });
    show();
    expect(await screen.findByText('My attendance rate')).toBeInTheDocument();
    expect(screen.getByText('80%')).toBeInTheDocument();
    expect(screen.getByText('₹45,000')).toBeInTheDocument();
  });
});

describe('the punctuality part of the reports', () => {
  it('shows an employee how late they were, on time rate, usual arrival and hours', async () => {
    h.user = { _id: 'u1', firstName: 'Asha', lastName: 'Rao', role: 'Sales' };
    hrService.getMyHrReport.mockResolvedValue({
      success: true,
      data: {
        attendance: { present: 3 }, leave: {}, latestPayslip: null,
        punctuality: { checkedIn: 3, lateDays: 2, onTimeDays: 1, totalLateMinutes: 125, avgLateMinutes: 63, onTimeRate: 33, avgArrival: '10:05', avgHoursWorked: 7.5 },
        arrivalBins: [{ label: '9:30-10:00', value: 1 }, { label: '10:00-10:30', value: 2 }],
        days: [{ date: '2026-12-01', status: 'present', arrival: '09:20', lateByMinutes: 0, hours: 8 }, { date: '2026-12-02', status: 'present', arrival: '10:35', lateByMinutes: 65, hours: 7.5 }, { date: '2026-12-03', status: 'present', arrival: '10:30', lateByMinutes: 60, hours: 7 }]
      }
    });
    show();
    expect(await screen.findByText('On-time arrivals')).toBeInTheDocument();
    expect(screen.getByText('33%')).toBeInTheDocument();
    expect(screen.getByText('2 late of 3 check-ins')).toBeInTheDocument();
    expect(screen.getByText('2h 5m')).toBeInTheDocument(); // 125 minutes lost
    expect(screen.getByText('10:05')).toBeInTheDocument();
    expect(screen.getByRole('figure', { name: 'Minutes late each day' })).toBeInTheDocument();
    expect(screen.getByRole('figure', { name: 'Hours worked each day' })).toBeInTheDocument();
    expect(screen.getByRole('figure', { name: 'Arrival times' })).toBeInTheDocument();
  });

  it('shows the team lateness, who lost the most time, leave types, salary and task progress', async () => {
    h.user = { _id: 'admin1', firstName: 'Admin', lastName: 'User', role: 'Admin' };
    hrService.listDepartments.mockResolvedValue({ success: true, data: [] });
    hrService.getTeamHrReport.mockResolvedValue({
      success: true,
      data: {
        rows: [{ user: { _id: 'u1', firstName: 'Asha', lastName: 'Rao', hrStatus: 'verified' }, attendance: { present: 10 }, leave: {}, late: { days: 3, minutes: 95 } }, { user: { _id: 'u2', firstName: 'Raj', lastName: 'Shah', hrStatus: 'verified' }, attendance: { present: 10 }, leave: {}, late: { days: 0, minutes: 0 } }],
        dailyTrend: [],
        punctuality: { checkedIn: 20, lateDays: 3, onTimeDays: 17, totalLateMinutes: 95, avgLateMinutes: 32, onTimeRate: 85, avgArrival: '09:41', avgHoursWorked: 8.2 },
        arrivalBins: [{ label: '9:00-9:30', value: 17 }, { label: '10:00-10:30', value: 3 }],
        lateTrend: [{ date: '2026-12-01', checkedIn: 2, late: 1, lateMinutes: 30 }],
        topLate: [{ name: 'Asha Rao', days: 3, minutes: 95 }],
        leaveByType: { casual: 2, sick: 1 },
        payrollTrend: [{ year: 2026, month: 11, total: 90000, count: 2 }],
        taskStatus: { done: 3, pending: 1 }
      }
    });
    show();
    expect(await screen.findByText('Team summary')).toBeInTheDocument();
    expect(await screen.findByText('85%')).toBeInTheDocument(); // on-time
    expect(screen.getByText('32 min')).toBeInTheDocument(); // average lateness
    expect(screen.getByText('75%')).toBeInTheDocument(); // tasks done
    expect(screen.getByText('1h 35m · 3 days')).toBeInTheDocument();
    expect(screen.getByRole('figure', { name: 'Late arrivals each day' })).toBeInTheDocument();
    expect(screen.getByRole('figure', { name: 'Salary paid each month' })).toBeInTheDocument();
    expect(screen.getByText('Leave by type')).toBeInTheDocument();
    expect(screen.getByText('3 late days')).toBeInTheDocument();
    expect(screen.getByText('On time')).toBeInTheDocument();
  });
});

describe('an Admin', () => {
  it('also sees the team summary', async () => {
    h.user = { _id: 'admin1', firstName: 'Admin', lastName: 'User', role: 'Admin' };
    hrService.listDepartments.mockResolvedValue({ success: true, data: [] });
    hrService.getTeamHrReport.mockResolvedValue({
      success: true,
      data: { rows: [{ user: { _id: 'u1', firstName: 'Asha', lastName: 'Rao' }, attendance: { present: 10 }, leave: {} }] }
    });
    show();
    expect(await screen.findByText('Team summary')).toBeInTheDocument();
    expect((await screen.findAllByText('Asha Rao')).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: /export data/i })).toBeInTheDocument();
  });
});
