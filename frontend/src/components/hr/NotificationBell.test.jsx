import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const h = vi.hoisted(() => ({ token: 'tok', navigate: vi.fn(), showToast: vi.fn(), handlers: {}, socket: null }));
vi.mock('../../services/hrService', () => ({ default: { markThreadRead: vi.fn(async () => ({ success: true })) } }));
vi.mock('../../services/webPush', () => ({
  refreshBrowserPush: vi.fn(), showSystemNotification: vi.fn()
}));
vi.mock('./NotificationSettings', () => ({ default: () => <div>settings-panel</div> }));
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, useNavigate: () => h.navigate };
});
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ token: h.token }) }));
vi.mock('../../services/socket', () => ({ getSocket: vi.fn(async () => h.socket) }));
vi.mock('../../services/notificationService', () => ({
  default: { list: vi.fn(), markRead: vi.fn(), markAllRead: vi.fn(), seen: vi.fn(async () => ({ success: true })), remove: vi.fn(async () => ({ success: true })), clearAll: vi.fn(async () => ({ success: true })) }
}));

import notificationService from '../../services/notificationService';
import hrService from '../../services/hrService';
import { setActiveChat } from '../../utils/activeChat';
import NotificationBell from './NotificationBell';

const show = (path = '/hr') => render(<MemoryRouter initialEntries={[path]}><NotificationBell /></MemoryRouter>);

const item = { _id: 'n1', type: 'announcement', title: 'Holiday notice', body: 'Office closed.', link: '/hr/announcements', read: false, createdAt: new Date().toISOString() };

beforeEach(() => {
  notificationService.list.mockReset();
  notificationService.markRead.mockReset();
  notificationService.remove.mockClear();
  notificationService.seen.mockClear();
  notificationService.clearAll.mockClear();
  notificationService.markAllRead.mockReset();
  h.navigate.mockReset();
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
  const chat = (over = {}) => ({ _id: 'c1', type: 'chat_message', title: 'New message from Asha', body: 'hello', link: '/hr/chat/t1', read: false, createdAt: new Date().toISOString(), meta: { senderName: 'Asha Rao', conversationName: '' }, ...over });
  const live = async (n) => {
    notificationService.list.mockResolvedValue({ success: true, data: { notifications: [], unreadCount: 0 } });
    show();
    await waitFor(() => expect(h.handlers.notification).toBeTypeOf('function'));
    act(() => h.handlers.notification(n));
  };

  it('adds an incoming message to the bell and pops it up', async () => {
    await live(chat());
    await waitFor(() => expect(screen.getByLabelText(/1 unread/)).toBeInTheDocument());
    // the in-app popup shows who wrote, the text and a View action; a second copy of the same notification adds no second popup
    expect(await screen.findByText('Asha Rao')).toBeInTheDocument();
    expect(screen.getByText('hello')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'View' })).toBeInTheDocument();
    act(() => h.handlers.notification(chat()));
    expect(screen.getAllByRole('button', { name: 'View' })).toHaveLength(1);
  });

  it('opens the conversation from the popup and removes the notification', async () => {
    await live(chat());
    await userEvent.click(await screen.findByRole('button', { name: 'View' }));
    expect(h.navigate).toHaveBeenCalledWith('/hr/chat/t1');
    expect(screen.queryByText('Asha Rao')).not.toBeInTheDocument();
    expect(notificationService.remove).toHaveBeenCalledWith('c1');
  });

  it('can be dismissed without opening it', async () => {
    await live(chat());
    await userEvent.click(await screen.findByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByText('Asha Rao')).not.toBeInTheDocument();
    expect(h.navigate).not.toHaveBeenCalled();
  });

  it('opens the notification settings from the bell', async () => {
    notificationService.list.mockResolvedValue({ success: true, data: { notifications: [], unreadCount: 0 } });
    show();
    await userEvent.click(await screen.findByLabelText('Notifications'));
    await userEvent.click(screen.getByRole('button', { name: 'Notification settings' }));
    expect(await screen.findByText('settings-panel')).toBeInTheDocument();
  });

  it('does not add a message for the conversation that is open on screen, and clears it on the server', async () => {
    setActiveChat('t1');
    await live(chat());
    expect(screen.queryByLabelText(/unread/)).not.toBeInTheDocument();
    expect(screen.queryByText('Asha Rao')).not.toBeInTheDocument(); // no popup either
    expect(hrService.markThreadRead).toHaveBeenCalledWith('t1');
  });

  it('removes a conversation\'s notifications from the bell once it has been read', async () => {
    await live(chat());
    await waitFor(() => expect(screen.getByLabelText(/1 unread/)).toBeInTheDocument());
    act(() => h.handlers['notification:removed']({ link: '/hr/chat/t1' }));
    await waitFor(() => expect(screen.queryByLabelText(/unread/)).not.toBeInTheDocument());
  });
});

describe('opening the page a notification is about finishes it', () => {
  const note = (over = {}) => ({ _id: 'x1', type: 'announcement', title: 'Holiday notice', body: 'Closed Friday', link: '/hr/announcements', read: false, createdAt: new Date().toISOString(), ...over });

  it('removes it from the bell when the person is already on that page when the list loads', async () => {
    notificationService.list.mockResolvedValue({ success: true, data: { notifications: [note(), note({ _id: 'x2', link: '/hr/leave', title: 'Leave' })], unreadCount: 2 } });
    show('/hr/announcements');
    await waitFor(() => expect(notificationService.seen).toHaveBeenCalledWith('/hr/announcements'));
    await waitFor(() => expect(screen.getByLabelText(/1 unread/)).toBeInTheDocument()); // only the leave one is left
    await userEvent.click(screen.getByLabelText(/1 unread/));
    expect(screen.queryByText('Holiday notice')).not.toBeInTheDocument();
    expect(screen.getByText('Leave')).toBeInTheDocument();
  });

  it('still shows a notification that ARRIVES while the person is on that page (the page may not refresh itself)', async () => {
    notificationService.list.mockResolvedValue({ success: true, data: { notifications: [], unreadCount: 0 } });
    show('/hr/announcements');
    await waitFor(() => expect(h.handlers.notification).toBeTypeOf('function'));
    act(() => h.handlers.notification(note()));
    await waitFor(() => expect(screen.getByLabelText(/1 unread/)).toBeInTheDocument());
    expect(await screen.findByRole('button', { name: 'View' })).toBeInTheDocument();
    expect(notificationService.seen).not.toHaveBeenCalled();
  });

  it('still shows a notification for a different page', async () => {
    notificationService.list.mockResolvedValue({ success: true, data: { notifications: [], unreadCount: 0 } });
    show('/hr/leave');
    await waitFor(() => expect(h.handlers.notification).toBeTypeOf('function'));
    act(() => h.handlers.notification(note()));
    await waitFor(() => expect(screen.getByLabelText(/1 unread/)).toBeInTheDocument());
    expect(notificationService.seen).not.toHaveBeenCalled();
  });
});
