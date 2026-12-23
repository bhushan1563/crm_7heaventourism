import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const h = vi.hoisted(() => ({ showToast: vi.fn(), socket: { on: vi.fn(), off: vi.fn() } }));
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ token: 't', user: { role: 'Admin' } }) }));
vi.mock('../../services/socket', () => ({ getSocket: async () => h.socket }));
vi.mock('../../context/ToastContext', () => ({ useToast: () => ({ showToast: h.showToast }) }));
vi.mock('../../services/api', () => ({ getErrorMessage: (e, fallback) => e?.message || fallback, default: {} }));
vi.mock('../../services/hrService', () => ({
  default: { listPendingOnboarding: vi.fn(), decideOnboarding: vi.fn(), listDepartments: vi.fn() }
}));
vi.mock('../../services/mediaService', () => ({ mediaUrl: (token) => `https://cdn.test/${token}` }));

import hrService from '../../services/hrService';
import AdminOnboardingQueuePage from './AdminOnboardingQueuePage';

const show = () => render(<MemoryRouter><AdminOnboardingQueuePage /></MemoryRouter>);

beforeEach(() => {
  for (const fn of Object.values(hrService)) fn.mockReset();
  h.showToast.mockReset();
  h.socket.on.mockReset();
  h.socket.off.mockReset();
});
afterEach(cleanup);

describe('the pending onboarding verification queue', () => {
  it('lists people waiting to be verified', async () => {
    hrService.listPendingOnboarding.mockResolvedValue({
      success: true,
      data: [{ _id: 'e1', firstName: 'Asha', lastName: 'Rao', email: 'asha@example.com', role: 'Sales', hrProfile: { aadharNumber: '1234', panNumber: 'ABCDE1234F' } }]
    });
    hrService.listDepartments.mockResolvedValue({ success: true, data: [{ _id: 'd1', name: 'Operations' }] });
    show();
    expect(await screen.findByText('HR Onboarding - pending verification')).toBeInTheDocument();
    expect(screen.getByText(/Asha Rao/)).toBeInTheDocument();
  });

  it('approves a submission with a chosen department', async () => {
    hrService.listPendingOnboarding.mockResolvedValue({
      success: true,
      data: [{ _id: 'e1', firstName: 'Asha', lastName: 'Rao', email: 'asha@example.com', role: 'Sales', hrProfile: {} }]
    });
    hrService.listDepartments.mockResolvedValue({ success: true, data: [{ _id: 'd1', name: 'Operations' }] });
    hrService.decideOnboarding.mockResolvedValue({ success: true, message: 'Onboarding verified.' });
    show();
    await screen.findByText(/Asha Rao/);
    // once she is approved the server no longer lists her, and the queue re-reads it
    hrService.listPendingOnboarding.mockResolvedValue({ success: true, data: [] });
    await userEvent.selectOptions(screen.getByRole('combobox', { name: /department for asha rao/i }), 'd1');
    await userEvent.click(screen.getByRole('button', { name: /approve/i }));
    await waitFor(() => expect(hrService.decideOnboarding).toHaveBeenCalledWith('e1', expect.objectContaining({ decision: 'approved', departmentId: 'd1' })));
    await waitFor(() => expect(screen.queryByText(/Asha Rao/)).not.toBeInTheDocument());
  });

  it('rejects a submission with a reason', async () => {
    hrService.listPendingOnboarding.mockResolvedValue({
      success: true,
      data: [{ _id: 'e1', firstName: 'Asha', lastName: 'Rao', email: 'asha@example.com', role: 'Sales', hrProfile: {} }]
    });
    hrService.listDepartments.mockResolvedValue({ success: true, data: [] });
    hrService.decideOnboarding.mockResolvedValue({ success: true, message: 'Onboarding rejected.' });
    show();
    await screen.findByText(/Asha Rao/);
    await userEvent.type(screen.getByRole('textbox', { name: /rejection reason for asha rao/i }), 'Blurry photo');
    await userEvent.click(screen.getByRole('button', { name: /reject/i }));
    await waitFor(() => expect(hrService.decideOnboarding).toHaveBeenCalledWith('e1', expect.objectContaining({ decision: 'rejected', reason: 'Blurry photo' })));
  });

  it('shows an empty state when nothing is pending', async () => {
    hrService.listPendingOnboarding.mockResolvedValue({ success: true, data: [] });
    hrService.listDepartments.mockResolvedValue({ success: true, data: [] });
    show();
    expect(await screen.findByText(/Nothing to verify right now/)).toBeInTheDocument();
  });
});

describe('the person\'s photo', () => {
  it('shows the photo they took, to check them against their documents, linking to the full-size picture', async () => {
    hrService.listPendingOnboarding.mockResolvedValue({
      success: true,
      data: [
        { _id: 'e1', firstName: 'Asha', lastName: 'Rao', email: 'asha@example.com', role: 'Sales', hrProfile: { aadharNumber: '1234', panNumber: 'ABCDE1234F', photoToken: 'tok-face' } },
        { _id: 'e2', firstName: 'Old', lastName: 'Submission', email: 'old@example.com', role: 'Sales', hrProfile: { aadharNumber: '5678' } }
      ]
    });
    hrService.listDepartments.mockResolvedValue({ success: true, data: [] });
    show();
    const link = await screen.findByRole('link', { name: 'Photo of Asha Rao' });
    expect(link).toHaveAttribute('href', 'https://cdn.test/tok-face');
    expect(screen.getByRole('img', { name: 'Asha Rao' })).toBeInTheDocument();
    // an older submission made before photos were asked for simply has none
    expect(screen.queryByRole('link', { name: 'Photo of Old Submission' })).not.toBeInTheDocument();
  });
});

describe('live updates', () => {
  const row = (over = {}) => ({ _id: 'e1', firstName: 'Asha', lastName: 'Rao', email: 'a@x.com', role: 'Sales', hrProfile: { submittedAt: new Date().toISOString() }, ...over });

  it('flags a fresh submission as New and shows how many are waiting', async () => {
    hrService.listPendingOnboarding.mockResolvedValue({ success: true, data: [row(), row({ _id: 'e2', firstName: 'Old', hrProfile: { submittedAt: '2020-01-01T00:00:00Z' } })] });
    hrService.listDepartments.mockResolvedValue({ success: true, data: [] });
    show();
    expect(await screen.findByText('2 waiting')).toBeInTheDocument();
    expect(screen.getAllByText('New')).toHaveLength(1);
  });

  it('adds a newly submitted person when an onboarding notification arrives, without a loading screen', async () => {
    hrService.listPendingOnboarding.mockResolvedValueOnce({ success: true, data: [] });
    hrService.listDepartments.mockResolvedValue({ success: true, data: [] });
    show();
    expect(await screen.findByText('Nothing to verify right now')).toBeInTheDocument();
    await waitFor(() => expect(h.socket.on).toHaveBeenCalledWith('notification', expect.any(Function)));
    const onNotification = h.socket.on.mock.calls.find(([name]) => name === 'notification')[1];

    hrService.listPendingOnboarding.mockResolvedValue({ success: true, data: [row({ firstName: 'Newbie' })] });
    onNotification({ type: 'chat_message' }); // unrelated events do not reload anything
    expect(hrService.listPendingOnboarding).toHaveBeenCalledTimes(1);
    onNotification({ type: 'onboarding_submitted' });
    expect(await screen.findByText(/Newbie Rao/)).toBeInTheDocument();
  });
});
