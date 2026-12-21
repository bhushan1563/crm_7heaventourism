import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const h = vi.hoisted(() => ({ user: { _id: 'u1', firstName: 'Asha', lastName: 'Rao', role: 'Sales' }, showToast: vi.fn() }));
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: h.user }) }));
vi.mock('../../context/ToastContext', () => ({ useToast: () => ({ showToast: h.showToast }) }));
vi.mock('../../services/api', () => ({ getErrorMessage: (e, fallback) => e?.message || fallback, default: {} }));
vi.mock('../../services/hrService', () => ({
  default: { createLeave: vi.fn(), getMyLeave: vi.fn(), getLeaveForApproval: vi.fn(), decideLeave: vi.fn() }
}));

import hrService from '../../services/hrService';
import LeaveManagementPage from './LeaveManagementPage';

const show = () => render(<MemoryRouter><LeaveManagementPage /></MemoryRouter>);

beforeEach(() => {
  for (const fn of Object.values(hrService)) fn.mockReset();
  h.showToast.mockReset();
  h.user = { _id: 'u1', firstName: 'Asha', lastName: 'Rao', role: 'Sales' };
  hrService.getMyLeave.mockResolvedValue({ success: true, data: [] });
  hrService.getLeaveForApproval.mockResolvedValue({ success: false, message: 'Permission Denied: you do not manage a department.' });
});
afterEach(cleanup);

describe('an employee', () => {
  it('submits a leave request', async () => {
    hrService.createLeave.mockResolvedValue({ success: true, message: 'Leave request submitted.', data: { _id: 'l1' } });
    show();
    await userEvent.type(screen.getByLabelText('From date'), '2026-12-24');
    await userEvent.type(screen.getByLabelText('To date'), '2026-12-26');
    await userEvent.type(screen.getByLabelText('Reason'), 'Family function.');
    await userEvent.click(screen.getByRole('button', { name: /submit request/i }));
    await waitFor(() => expect(hrService.createLeave).toHaveBeenCalledWith({ type: 'casual', fromDate: '2026-12-24', toDate: '2026-12-26', reason: 'Family function.' }));
    expect(h.showToast).toHaveBeenCalledWith('Leave request submitted.', 'success');
  });

  it('lists its own requests in a table', async () => {
    hrService.getMyLeave.mockResolvedValue({
      success: true,
      data: [{ _id: 'l1', type: 'casual', fromDate: '2026-12-24', toDate: '2026-12-26', reason: 'Family function.', status: 'pending', approverNote: '' }]
    });
    show();
    expect(await screen.findByText('Family function.')).toBeInTheDocument();
    expect(screen.getByText('Pending')).toBeInTheDocument();
  });

  it('shows no approval queue when the person manages no department', async () => {
    show();
    await screen.findByText('Request leave');
    expect(screen.queryByText('Leave requests awaiting your approval')).not.toBeInTheDocument();
  });
});

describe('a department manager', () => {
  it('sees the approval queue and can approve a request', async () => {
    hrService.getLeaveForApproval.mockResolvedValue({
      success: true,
      data: [{ _id: 'l1', type: 'casual', fromDate: '2026-12-24', toDate: '2026-12-26', reason: 'Family function.', user: { firstName: 'Rahul', lastName: 'Shah' } }]
    });
    hrService.decideLeave.mockResolvedValue({ success: true, message: 'Leave approved.' });
    show();
    expect(await screen.findByText('Rahul Shah')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /approve/i }));
    await waitFor(() => expect(hrService.decideLeave).toHaveBeenCalledWith('l1', expect.objectContaining({ decision: 'approved' })));
    await waitFor(() => expect(screen.queryByText('Rahul Shah')).not.toBeInTheDocument());
  });
});

describe('an Admin', () => {
  beforeEach(() => {
    h.user = { _id: 'admin1', firstName: 'Admin', lastName: 'User', role: 'Admin' };
  });

  it('sees the approval queue but not the request form', async () => {
    hrService.getLeaveForApproval.mockResolvedValue({ success: true, data: [] });
    show();
    expect(await screen.findByText('Leave requests awaiting your approval')).toBeInTheDocument();
    expect(screen.queryByText('Request leave')).not.toBeInTheDocument();
  });
});
