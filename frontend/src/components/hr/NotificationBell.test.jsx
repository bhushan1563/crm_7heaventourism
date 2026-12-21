import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const h = vi.hoisted(() => ({ token: 'tok', navigate: vi.fn(), showToast: vi.fn(), handlers: {}, socket: null }));
vi.mock('../../context/ToastContext', () => ({ useToast: () => ({ showToast: h.showToast }) }));
vi.mock('../../services/hrService', () => ({ default: { markThreadRead: vi.fn(async () => ({ success: true })) } }));
vi.mock('../../services/webPush', () => ({
  isNotificationSupported: () => false, notificationPermission: () => 'default', enableBrowserPush: vi.fn(),
  refreshBrowserPush: vi.fn(), showSystemNotification: vi.fn()
}));
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, useNavigate: () => h.navigate };
});
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ token: h.token }) }));
vi.mock('../../services/socket', () => ({ getSocket: vi.fn(async () => h.socket) }));
vi.mock('../../services/notificationService', () => ({
  default: { list: vi.fn(), markRead: vi.fn(), markAllRead: vi.fn(), remove: vi.fn(async () => ({ success: true })), clearAll: vi.fn(async () => ({ success: true })) }
}));

import notificationService from '../../services/notificationService';
import hrService from '../../services/hrService';
import { setActiveChat } from '../../utils/activeChat';
import NotificationBell from './NotificationBell';

const show = () => render(<MemoryRouter><NotificationBell /></MemoryRouter>);

const item = { _id: 'n1', type: 'announcement', title: 'Holiday notice', body: 'Office closed.', link: '/hr/announcements', read: false, createdAt: new Date().toISOString() };

beforeEach(() => {
  notificationService.list.mockReset();
  notificationService.markRead.mockReset();
  notificationService.remove.mockClear();
  notificationService.clearAll.mockClear();
  notificationService.markAllRead.mockReset();
  h.navigate.mockReset();
  h.showToast.mockReset();
  hrService.markThreadRead.mockClear();
  setActiveChat('');
  h.handlers = {};
  h.socket = { on: (name, fn) => { h.handlers[name] = fn; }, off: () => {} };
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

  it('removes an item from the bell and navigates to its link when it is clicked', async () => {
    notificationService.list.mockResolvedValue({ success: true, data: { notifications: [item], unreadCount: 1 } });
    show();
    await userEvent.click(await screen.findByLabelText(/1 unread/));
    await userEvent.click(await screen.findByText('Holiday notice'));
    await waitFor(() => expect(notificationService.remove).toHaveBeenCalledWith('n1'));
    expect(h.navigate).toHaveBeenCalledWith('/hr/announcements');
    expect(screen.queryByText('Holiday notice')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Notifications' })).toBeInTheDocument(); // badge gone
  });

  it('clears everything, emptying the bell and the badge', async () => {
    notificationService.list.mockResolvedValue({ success: true, data: { notifications: [item], unreadCount: 1 } });
    show();
    await userEvent.click(await screen.findByLabelText(/1 unread/));
    await userEvent.click(await screen.findByRole('button', { name: /clear all/i }));
    await waitFor(() => expect(notificationService.clearAll).toHaveBeenCalled());
    expect(screen.getByRole('button', { name: 'Notifications' })).toBeInTheDocument();
    expect(await screen.findByText('No notifications yet.')).toBeInTheDocument();
  });

  it('shows an empty state with no notifications', async () => {
    notificationService.list.mockResolvedValue({ success: true, data: { notifications: [], unreadCount: 0 } });
    show();
    await userEvent.click(await screen.findByLabelText('Notifications'));
    expect(await screen.findByText('No notifications yet.')).toBeInTheDocument();
  });
});

describe('live notifications', () => {
  const chat = (over = {}) => ({ _id: 'c1', type: 'chat_message', title: 'New message from Asha', body: 'hello', link: '/hr/chat/t1', read: false, createdAt: new Date().toISOString(), ...over });
  const live = async (n) => {
    notificationService.list.mockResolvedValue({ success: true, data: { notifications: [], unreadCount: 0 } });
    show();
    await waitFor(() => expect(h.handlers.notification).toBeTypeOf('function'));
    act(() => h.handlers.notification(n));
  };

  it('adds an incoming message to the bell and pops it up', async () => {
    await live(chat());
    await waitFor(() => expect(screen.getByLabelText(/1 unread/)).toBeInTheDocument());
    expect(h.showToast).toHaveBeenCalledWith('New message from Asha: hello', 'info');
  });

  it('does not add a message for the conversation that is open on screen, and clears it on the server', async () => {
    setActiveChat('t1');
    await live(chat());
    expect(screen.queryByLabelText(/unread/)).not.toBeInTheDocument();
    expect(h.showToast).not.toHaveBeenCalled();
    expect(hrService.markThreadRead).toHaveBeenCalledWith('t1');
  });

  it('removes a conversation\'s notifications from the bell once it has been read', async () => {
    await live(chat());
    await waitFor(() => expect(screen.getByLabelText(/1 unread/)).toBeInTheDocument());
    act(() => h.handlers['notification:removed']({ link: '/hr/chat/t1' }));
    await waitFor(() => expect(screen.queryByLabelText(/unread/)).not.toBeInTheDocument());
  });
});
