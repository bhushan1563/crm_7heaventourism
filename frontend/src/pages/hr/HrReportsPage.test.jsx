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
