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
  default: { listAnnouncements: vi.fn(), createAnnouncement: vi.fn(), updateAnnouncement: vi.fn(), deleteAnnouncement: vi.fn() }
}));

import hrService from '../../services/hrService';
import AnnouncementsPage from './AnnouncementsPage';

const show = () => render(<MemoryRouter><AnnouncementsPage /></MemoryRouter>);

const item = { _id: 'a1', title: 'Holiday notice', body: 'Office closed Monday.', pinned: false, createdByName: 'Admin User', createdAt: '2026-12-10T00:00:00.000Z' };

beforeEach(() => {
  for (const fn of Object.values(hrService)) fn.mockReset();
  h.showToast.mockReset();
  hrService.listAnnouncements.mockResolvedValue({ success: true, data: [item] });
});
afterEach(cleanup);

describe('an employee', () => {
  it('sees announcements but no post/edit/delete controls', async () => {
    h.user = { _id: 'u1', firstName: 'Asha', lastName: 'Rao', role: 'Sales' };
    show();
    expect(await screen.findByText('Holiday notice')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /new announcement/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /delete/i })).not.toBeInTheDocument();
  });
});

describe('an Admin', () => {
  beforeEach(() => { h.user = { _id: 'admin1', firstName: 'Admin', lastName: 'User', role: 'Admin' }; });

  it('can post a new announcement', async () => {
    hrService.createAnnouncement.mockResolvedValue({ success: true, data: item });
    show();
    await userEvent.click(await screen.findByRole('button', { name: /new announcement/i }));
    await userEvent.type(screen.getByLabelText('Title'), 'Team outing');
    await userEvent.type(screen.getByLabelText('Announcement'), 'Friday at 5pm.');
    await userEvent.click(screen.getByRole('button', { name: /^save$/i }));
    await waitFor(() => expect(hrService.createAnnouncement).toHaveBeenCalledWith(expect.objectContaining({ title: 'Team outing', body: 'Friday at 5pm.' })));
  });

  it('can delete an announcement', async () => {
    hrService.deleteAnnouncement.mockResolvedValue({ success: true, message: 'Announcement removed.' });
    show();
    await userEvent.click(await screen.findByRole('button', { name: /delete/i }));
    await waitFor(() => expect(hrService.deleteAnnouncement).toHaveBeenCalledWith('a1'));
  });
});
