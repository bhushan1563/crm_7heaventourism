import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const h = vi.hoisted(() => ({ user: { _id: 'u1', firstName: 'Asha', lastName: 'Rao', role: 'Sales' }, token: 'tok', showToast: vi.fn() }));
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: h.user, token: h.token }) }));
vi.mock('../../context/ToastContext', () => ({ useToast: () => ({ showToast: h.showToast }) }));
vi.mock('../../services/api', () => ({ getErrorMessage: (e, fallback) => e?.message || fallback, default: {} }));
vi.mock('../../services/socket', () => ({ getSocket: vi.fn(() => null) }));
vi.mock('../../services/hrService', () => ({
  default: { listThreads: vi.fn(), listMessages: vi.fn(), sendMessage: vi.fn(), markThreadRead: vi.fn(), listChatPeople: vi.fn(), createThread: vi.fn() }
}));

import hrService from '../../services/hrService';
import ChatPage from './ChatPage';

const show = () => render(<MemoryRouter><ChatPage /></MemoryRouter>);

const thread = { _id: 't1', type: 'direct', participants: [{ _id: 'u1', firstName: 'Asha', lastName: 'Rao' }, { _id: 'u2', firstName: 'Raj', lastName: 'Shah' }], lastMessagePreview: 'Hi', unreadCount: 0 };
const message = { _id: 'm1', thread: 't1', sender: { _id: 'u2' }, senderName: 'Raj Shah', text: 'Hi', createdAt: new Date().toISOString() };

beforeEach(() => {
  for (const fn of Object.values(hrService)) fn.mockReset();
  h.showToast.mockReset();
  hrService.markThreadRead.mockResolvedValue({ success: true });
});
afterEach(cleanup);

describe('the chat page', () => {
  it('lists conversations and loads messages for the active one', async () => {
    hrService.listThreads.mockResolvedValue({ success: true, data: [thread] });
    hrService.listMessages.mockResolvedValue({ success: true, data: [message] });
    show();
    expect(await screen.findAllByText('Raj Shah')).not.toHaveLength(0);
    expect(await screen.findByText('Hi')).toBeInTheDocument();
  });

  it('sends a message', async () => {
    hrService.listThreads.mockResolvedValue({ success: true, data: [thread] });
    hrService.listMessages.mockResolvedValue({ success: true, data: [] });
    hrService.sendMessage.mockResolvedValue({ success: true, data: { ...message, _id: 'm2', text: 'Hello!', senderName: 'Asha Rao', sender: { _id: 'u1' } } });
    show();
    await screen.findAllByText('Raj Shah');
    const input = screen.getByPlaceholderText('Write a message…');
    await userEvent.type(input, 'Hello!');
    await userEvent.click(screen.getByRole('button', { name: /send message/i }));
    await waitFor(() => expect(hrService.sendMessage).toHaveBeenCalledWith('t1', { text: 'Hello!' }));
  });

  it('shows an empty state and lets a person start a new conversation', async () => {
    hrService.listThreads.mockResolvedValue({ success: true, data: [] });
    hrService.listChatPeople.mockResolvedValue({ success: true, data: [{ _id: 'u2', firstName: 'Raj', lastName: 'Shah' }] });
    hrService.createThread.mockResolvedValue({ success: true, data: thread });
    hrService.listMessages.mockResolvedValue({ success: true, data: [] });
    show();
    expect(await screen.findByText('No conversations yet.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /new chat/i }));
    await userEvent.click((await screen.findAllByRole('checkbox'))[0]);
    await userEvent.click(screen.getByRole('button', { name: /start chat/i }));
    await waitFor(() => expect(hrService.createThread).toHaveBeenCalledWith({ participantIds: ['u2'], type: 'direct', name: undefined }));
  });

  it('tells the person why starting a conversation failed, instead of the button silently doing nothing', async () => {
    hrService.listThreads.mockResolvedValue({ success: true, data: [] });
    hrService.listChatPeople.mockResolvedValue({ success: true, data: [{ _id: 'u2', firstName: 'Raj', lastName: 'Shah' }] });
    hrService.createThread.mockResolvedValue({ success: false, message: 'Please complete HR onboarding and get verified before using chat.' });
    show();
    expect(await screen.findByText('No conversations yet.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /new chat/i }));
    await userEvent.click((await screen.findAllByRole('checkbox'))[0]);
    await userEvent.click(screen.getByRole('button', { name: /start chat/i }));
    await waitFor(() => expect(h.showToast).toHaveBeenCalledWith('Please complete HR onboarding and get verified before using chat.', 'error'));
    // the conversation screen never opens, since nothing was created
    expect(screen.getByRole('button', { name: /start chat/i })).toBeInTheDocument();
  });
});
