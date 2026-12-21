import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const h = vi.hoisted(() => ({ token: 'tok', navigate: vi.fn() }));
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, useNavigate: () => h.navigate };
});
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ token: h.token }) }));
vi.mock('../../services/socket', () => ({ getSocket: vi.fn(() => null) }));
vi.mock('../../services/notificationService', () => ({
  default: { list: vi.fn(), markRead: vi.fn(), markAllRead: vi.fn() }
}));

import notificationService from '../../services/notificationService';
import NotificationBell from './NotificationBell';

const show = () => render(<MemoryRouter><NotificationBell /></MemoryRouter>);

const item = { _id: 'n1', type: 'announcement', title: 'Holiday notice', body: 'Office closed.', link: '/hr/announcements', read: false, createdAt: new Date().toISOString() };

beforeEach(() => {
  notificationService.list.mockReset();
  notificationService.markRead.mockReset();
  notificationService.markAllRead.mockReset();
  h.navigate.mockReset();
});
afterEach(cleanup);

describe('the notification bell', () => {
  it('shows the unread count badge and opens the dropdown with the list', async () => {
    notificationService.list.mockResolvedValue({ success: true, data: { notifications: [item], unreadCount: 1 } });
    show();
    await waitFor(() => expect(screen.getByLabelText(/1 unread/)).toBeInTheDocument());
    await userEvent.click(screen.getByLabelText(/1 unread/));
    expect(await screen.findByText('Holiday notice')).toBeInTheDocument();
  });

  it('marks an item read and navigates to its link when clicked', async () => {
    notificationService.list.mockResolvedValue({ success: true, data: { notifications: [item], unreadCount: 1 } });
    notificationService.markRead.mockResolvedValue({ success: true });
    show();
    await userEvent.click(await screen.findByLabelText(/1 unread/));
    await userEvent.click(await screen.findByText('Holiday notice'));
    await waitFor(() => expect(notificationService.markRead).toHaveBeenCalledWith('n1'));
    expect(h.navigate).toHaveBeenCalledWith('/hr/announcements');
  });

  it('marks all read, clearing the badge', async () => {
    notificationService.list.mockResolvedValue({ success: true, data: { notifications: [item], unreadCount: 1 } });
    notificationService.markAllRead.mockResolvedValue({ success: true });
    show();
    await userEvent.click(await screen.findByLabelText(/1 unread/));
    await userEvent.click(await screen.findByRole('button', { name: /mark all read/i }));
    await waitFor(() => expect(notificationService.markAllRead).toHaveBeenCalled());
    expect(screen.getByRole('button', { name: 'Notifications' })).toBeInTheDocument();
  });

  it('shows an empty state with no notifications', async () => {
    notificationService.list.mockResolvedValue({ success: true, data: { notifications: [], unreadCount: 0 } });
    show();
    await userEvent.click(await screen.findByLabelText('Notifications'));
    expect(await screen.findByText('No notifications yet.')).toBeInTheDocument();
  });
});
