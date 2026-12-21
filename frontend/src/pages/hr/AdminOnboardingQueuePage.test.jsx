import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const h = vi.hoisted(() => ({ showToast: vi.fn() }));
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
