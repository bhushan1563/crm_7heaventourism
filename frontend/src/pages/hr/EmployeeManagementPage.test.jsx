import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const h = vi.hoisted(() => ({ user: { _id: 'admin1', firstName: 'Admin', lastName: 'User', role: 'Admin' }, showToast: vi.fn() }));
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: h.user, can: () => true }) }));
vi.mock('../../context/ToastContext', () => ({ useToast: () => ({ showToast: h.showToast }) }));
vi.mock('../../services/api', () => ({ getErrorMessage: (e, fallback) => e?.message || fallback, default: {} }));
vi.mock('../../services/hrService', () => ({
  default: { listEmployees: vi.fn(), listDepartments: vi.fn(), updateEmployee: vi.fn(), getAttendanceReport: vi.fn() }
}));

import hrService from '../../services/hrService';
import EmployeeManagementPage from './EmployeeManagementPage';

const show = () => render(<MemoryRouter><EmployeeManagementPage /></MemoryRouter>);

beforeEach(() => {
  for (const fn of Object.values(hrService)) fn.mockReset();
  h.showToast.mockReset();
  h.user = { _id: 'admin1', firstName: 'Admin', lastName: 'User', role: 'Admin' };
  hrService.listDepartments.mockResolvedValue({ success: true, data: [{ _id: 'd1', name: 'Operations' }] });
  hrService.getAttendanceReport.mockResolvedValue({ success: true, data: [] });
  hrService.listEmployees.mockResolvedValue({
    success: true,
    data: [{ _id: 'u1', firstName: 'Asha', lastName: 'Rao', email: 'asha@7heaven.com', role: 'Sales', hrStatus: 'verified', department: null, employeeId: '', notificationEmail: '' }]
  });
});
afterEach(cleanup);

describe('an Admin', () => {
  it('lists employees as cards and can assign a department from the detail flyout', async () => {
    hrService.updateEmployee.mockResolvedValue({ success: true, data: { _id: 'u1', firstName: 'Asha', lastName: 'Rao', email: 'asha@7heaven.com', role: 'Sales', hrStatus: 'verified', department: { _id: 'd1', name: 'Operations' }, employeeId: '', notificationEmail: '' } });
    show();
    expect(await screen.findByText('Asha Rao')).toBeInTheDocument();
    await userEvent.click(screen.getByText('Asha Rao'));
    await userEvent.selectOptions(await screen.findByLabelText('Department for Asha Rao'), 'd1');
    await waitFor(() => expect(hrService.updateEmployee).toHaveBeenCalledWith('u1', { department: 'd1' }));
  });

  it('switches to Table View and can assign a department there too', async () => {
    hrService.updateEmployee.mockResolvedValue({ success: true, data: { _id: 'u1', firstName: 'Asha', lastName: 'Rao', email: 'asha@7heaven.com', role: 'Sales', hrStatus: 'verified', department: { _id: 'd1', name: 'Operations' }, employeeId: '', notificationEmail: '' } });
    show();
    expect(await screen.findByText('Asha Rao')).toBeInTheDocument();
    await userEvent.click(screen.getByText('Table View'));
    await userEvent.selectOptions(screen.getByLabelText('Department for Asha Rao'), 'd1');
    await waitFor(() => expect(hrService.updateEmployee).toHaveBeenCalledWith('u1', { department: 'd1' }));
  });

  it('offers an export button for the directory', async () => {
    show();
    expect(await screen.findByText('Asha Rao')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /export data/i })).toBeInTheDocument();
  });

  it('shows who has checked in today, and can filter the directory down to just them', async () => {
    hrService.listEmployees.mockResolvedValue({
      success: true,
      data: [
        { _id: 'u1', firstName: 'Asha', lastName: 'Rao', email: 'asha@7heaven.com', role: 'Sales', hrStatus: 'verified', department: null, employeeId: '', notificationEmail: '' },
        { _id: 'u2', firstName: 'Ravi', lastName: 'Shah', email: 'ravi@7heaven.com', role: 'Ops', hrStatus: 'verified', department: null, employeeId: '', notificationEmail: '' }
      ]
    });
    hrService.getAttendanceReport.mockResolvedValue({ success: true, data: [{ _id: 'a1', user: { _id: 'u1' }, checkIn: { time: '2026-12-21T03:30:00.000Z' } }] });
    show();
    expect(await screen.findByText('Asha Rao')).toBeInTheDocument();
    expect(screen.getByText('Ravi Shah')).toBeInTheDocument();
    expect(screen.getByText(/In ·/)).toBeInTheDocument();
    expect(screen.getAllByText('Not in yet').length).toBeGreaterThan(0);

    await userEvent.click(screen.getByRole('button', { name: /^In today/ }));
    expect(screen.getByText('Asha Rao')).toBeInTheDocument();
    expect(screen.queryByText('Ravi Shah')).not.toBeInTheDocument();
  });

  it('filters the directory by search text', async () => {
    hrService.listEmployees.mockResolvedValue({
      success: true,
      data: [
        { _id: 'u1', firstName: 'Asha', lastName: 'Rao', email: 'asha@7heaven.com', role: 'Sales', hrStatus: 'verified', department: null, employeeId: '', notificationEmail: '' },
        { _id: 'u2', firstName: 'Ravi', lastName: 'Shah', email: 'ravi@7heaven.com', role: 'Ops', hrStatus: 'verified', department: null, employeeId: '', notificationEmail: '' }
      ]
    });
    show();
    expect(await screen.findByText('Asha Rao')).toBeInTheDocument();
    expect(screen.getByText('Ravi Shah')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Search employees'), 'ravi');
    expect(screen.queryByText('Asha Rao')).not.toBeInTheDocument();
    expect(screen.getByText('Ravi Shah')).toBeInTheDocument();
  });
});

describe('a non-admin', () => {
  it('is told the page is for administrators', async () => {
    h.user = { _id: 'u1', firstName: 'Asha', lastName: 'Rao', role: 'Sales' };
    show();
    expect(await screen.findByText(/for administrators only/)).toBeInTheDocument();
    expect(hrService.listEmployees).not.toHaveBeenCalled();
  });
});
