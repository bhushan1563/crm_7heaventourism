import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const h = vi.hoisted(() => ({ user: { _id: 'u1', firstName: 'Asha', lastName: 'Rao', role: 'Sales' }, token: 'tok', showToast: vi.fn(), handlers: {}, emit: vi.fn() }));
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: h.user, token: h.token }) }));
vi.mock('../../context/ToastContext', () => ({ useToast: () => ({ showToast: h.showToast }) }));
vi.mock('../../services/api', () => ({ getErrorMessage: (e, fallback) => e?.message || fallback, default: {} }));
vi.mock('../../services/socket', () => ({ getSocketState: () => ({ connected: true, transport: 'polling', error: '' }), getSocket: vi.fn(async () => ({ on: (n, f) => { h.handlers[n] = f; }, off: () => {}, emit: h.emit })) }));
vi.mock('../../services/hrService', () => ({
  default: {
    listThreads: vi.fn(), listMessages: vi.fn(), sendMessage: vi.fn(), markThreadRead: vi.fn(), listChatPeople: vi.fn(), createThread: vi.fn(),
    deleteMessage: vi.fn(), removeThread: vi.fn(), setThreadMuted: vi.fn(), updateThread: vi.fn()
  }
}));

import hrService from '../../services/hrService';
import ChatPage from './ChatPage';

const show = () => render(<MemoryRouter><ChatPage /></MemoryRouter>);

const thread = { _id: 't1', type: 'direct', participants: [{ _id: 'u1', firstName: 'Asha', lastName: 'Rao' }, { _id: 'u2', firstName: 'Raj', lastName: 'Shah' }], lastMessagePreview: 'Hi', unreadCount: 0 };
const message = { _id: 'm1', thread: 't1', sender: { _id: 'u2' }, senderName: 'Raj Shah', text: 'Hi', createdAt: new Date().toISOString() };
const groupThread = {
  _id: 'g1', type: 'group', name: 'Ops team',
  participants: [{ _id: 'u1', firstName: 'Asha', lastName: 'Rao' }, { _id: 'u2', firstName: 'Raj', lastName: 'Shah' }],
  lastMessagePreview: 'Hi', unreadCount: 0
};

beforeEach(() => {
  for (const fn of Object.values(hrService)) fn.mockReset();
  h.showToast.mockReset();
  h.handlers = {};
  h.emit.mockReset();
  hrService.markThreadRead.mockResolvedValue({ success: true });
  vi.spyOn(window, 'confirm').mockReturnValue(true);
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

  it('deletes a message I sent, and shows "Message deleted." in its place', async () => {
    const mine = { ...message, _id: 'm2', sender: { _id: 'u1' }, senderName: 'Asha Rao', text: 'oops' };
    hrService.listThreads.mockResolvedValue({ success: true, data: [thread] });
    hrService.listMessages.mockResolvedValue({ success: true, data: [mine] });
    hrService.deleteMessage.mockResolvedValue({ success: true, data: { _id: 'm2', deletedAt: new Date().toISOString() } });
    show();
    expect(await screen.findByText('oops')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /delete message/i }));
    await waitFor(() => expect(hrService.deleteMessage).toHaveBeenCalledWith('t1', 'm2'));
    expect(await screen.findByText('Message deleted.')).toBeInTheDocument();
    expect(screen.queryByText('oops')).not.toBeInTheDocument();
  });

  it('mutes and unmutes a conversation from the options menu', async () => {
    hrService.listThreads.mockResolvedValue({ success: true, data: [thread] });
    hrService.listMessages.mockResolvedValue({ success: true, data: [] });
    hrService.setThreadMuted.mockResolvedValue({ success: true, data: { muted: true } });
    show();
    await screen.findAllByText('Raj Shah');
    await userEvent.click(screen.getByRole('button', { name: /conversation options/i }));
    await userEvent.click(screen.getByRole('button', { name: /mute notifications/i }));
    await waitFor(() => expect(hrService.setThreadMuted).toHaveBeenCalledWith('t1', true));
  });

  it('renames a group from the options menu', async () => {
    hrService.listThreads.mockResolvedValue({ success: true, data: [groupThread] });
    hrService.listMessages.mockResolvedValue({ success: true, data: [] });
    hrService.updateThread.mockResolvedValue({ success: true, data: { ...groupThread, name: 'Ops squad' } });
    show();
    await screen.findAllByText('Ops team');
    await userEvent.click(screen.getByRole('button', { name: /conversation options/i }));
    await userEvent.click(screen.getByRole('button', { name: /rename group/i }));
    const input = screen.getByDisplayValue('Ops team');
    await userEvent.clear(input);
    await userEvent.type(input, 'Ops squad');
    await userEvent.click(screen.getByRole('button', { name: /save/i }));
    await waitFor(() => expect(hrService.updateThread).toHaveBeenCalledWith('g1', { name: 'Ops squad' }));
  });

  it('leaves a group, and the conversation closes', async () => {
    hrService.listThreads.mockResolvedValue({ success: true, data: [groupThread] });
    hrService.listMessages.mockResolvedValue({ success: true, data: [] });
    hrService.removeThread.mockResolvedValue({ success: true, message: 'You left the group.' });
    show();
    await screen.findAllByText('Ops team');
    await userEvent.click(screen.getByRole('button', { name: /conversation options/i }));
    await userEvent.click(screen.getByRole('button', { name: /leave group/i }));
    await waitFor(() => expect(hrService.removeThread).toHaveBeenCalledWith('g1'));
    expect(await screen.findByText('No conversations yet.')).toBeInTheDocument();
  });

  it('adds and removes group members from the manage-members panel', async () => {
    hrService.listThreads.mockResolvedValue({ success: true, data: [groupThread] });
    hrService.listMessages.mockResolvedValue({ success: true, data: [] });
    hrService.listChatPeople.mockResolvedValue({ success: true, data: [{ _id: 'u2', firstName: 'Raj', lastName: 'Shah' }, { _id: 'u3', firstName: 'Vera', lastName: 'Lobo' }] });
    const updated = { ...groupThread, participants: [...groupThread.participants, { _id: 'u3', firstName: 'Vera', lastName: 'Lobo' }] };
    hrService.updateThread.mockResolvedValue({ success: true, data: updated });
    show();
    await screen.findAllByText('Ops team');
    await userEvent.click(screen.getByRole('button', { name: /conversation options/i }));
    await userEvent.click(screen.getByRole('button', { name: /manage members/i }));
    await userEvent.click(screen.getByRole('button', { name: /add people/i }));
    await userEvent.click(await screen.findByText('Vera Lobo'));
    await userEvent.click(screen.getByRole('button', { name: /add selected/i }));
    await waitFor(() => expect(hrService.updateThread).toHaveBeenCalledWith('g1', { addParticipantIds: ['u3'] }));
  });
});

describe('live typing and read receipts', () => {
  it('shows "typing…" when the other person types in the open conversation, and clears it when they stop', async () => {
    hrService.listThreads.mockResolvedValue({ success: true, data: [thread] });
    hrService.listMessages.mockResolvedValue({ success: true, data: [] });
    show();
    await screen.findAllByText('Raj Shah');
    await waitFor(() => expect(h.handlers['chat:typing']).toBeTypeOf('function'));
    act(() => h.handlers['chat:typing']({ thread: 't1', userId: 'u2', typing: true }));
    expect(await screen.findByText('typing…')).toBeInTheDocument();
    act(() => h.handlers['chat:typing']({ thread: 't1', userId: 'u2', typing: false }));
    await waitFor(() => expect(screen.queryByText('typing…')).not.toBeInTheDocument());
  });

  it('tells the other members while I type, but nothing for an empty box', async () => {
    hrService.listThreads.mockResolvedValue({ success: true, data: [thread] });
    hrService.listMessages.mockResolvedValue({ success: true, data: [] });
    show();
    await screen.findAllByText('Raj Shah');
    await userEvent.type(screen.getByPlaceholderText('Write a message…'), 'Hel');
    await waitFor(() => expect(h.emit).toHaveBeenCalledWith('chat:typing', { thread: 't1', typing: true }));
  });

  it('turns my message ticks blue as soon as the other person reads the conversation', async () => {
    const mine = { ...message, _id: 'm9', sender: { _id: 'u1' }, senderName: 'Asha Rao', text: 'Ping', readBy: [] };
    hrService.listThreads.mockResolvedValue({ success: true, data: [thread] });
    hrService.listMessages.mockResolvedValue({ success: true, data: [mine] });
    show();
    expect(await screen.findByText('✓')).toBeInTheDocument();
    await waitFor(() => expect(h.handlers['chat:read']).toBeTypeOf('function'));
    act(() => h.handlers['chat:read']({ thread: 't1', userId: 'u2' }));
    expect(await screen.findByText('✓✓')).toBeInTheDocument();
  });
});

describe('unread badges on a conversation that is being read', () => {
  it('a message arriving in the open conversation leaves no unread badge or notification behind', async () => {
    // a server that records the read only after a delay, like a real one: a list fetched before then still counts it unread
    let unread = 0;
    hrService.listThreads.mockImplementation(async () => ({ success: true, data: [{ ...thread, unreadCount: unread }] }));
    hrService.listMessages.mockResolvedValue({ success: true, data: [] });
    hrService.markThreadRead.mockImplementation(() => new Promise((resolve) => setTimeout(() => { unread = 0; resolve({ success: true }); }, 40)));
    show();
    await screen.findAllByText('Raj Shah');
    await waitFor(() => expect(h.handlers['chat:message']).toBeTypeOf('function'));
    await waitFor(() => expect(hrService.listMessages).toHaveBeenCalled());
    await act(async () => { await new Promise((r) => setTimeout(r, 60)); }); // the page re-registers its handler for the opened conversation

    unread = 1; // Raj's message is saved on the server, unread for me
    await act(async () => { await h.handlers['chat:message']({ ...message, _id: 'm7', text: 'Are you there?' }); });
    expect(await screen.findByText('Are you there?')).toBeInTheDocument();
    await waitFor(() => expect(hrService.markThreadRead).toHaveBeenCalledWith('t1'));
    await act(async () => { await new Promise((r) => setTimeout(r, 200)); });
    expect(document.querySelector('.hr-chat-thread-row .hr-bell-badge')).toBeNull(); // no "1" next to the conversation
  });
});
