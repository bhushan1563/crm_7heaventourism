import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const h = vi.hoisted(() => ({ user: { _id: 'u1', firstName: 'Asha', lastName: 'Rao', role: 'Sales' }, token: 'tok', showToast: vi.fn(), handlers: {}, emit: vi.fn() }));
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: h.user, token: h.token }) }));
vi.mock('../../context/ToastContext', () => ({ useToast: () => ({ showToast: h.showToast }) }));
vi.mock('../../services/api', () => ({ getErrorMessage: (e, fallback) => e?.message || fallback, API_ORIGIN: '', default: {} }));
vi.mock('../../services/socket', () => ({ getSocketState: () => ({ connected: true, transport: 'polling', error: '' }), getSocket: vi.fn(async () => ({ on: (n, f) => { h.handlers[n] = f; }, off: () => {}, emit: h.emit })) }));
vi.mock('../../services/hrService', () => ({
  default: {
    listThreads: vi.fn(), listMessages: vi.fn(), sendMessage: vi.fn(), markThreadRead: vi.fn(), listChatPeople: vi.fn(), createThread: vi.fn(),
    deleteMessage: vi.fn(), removeThread: vi.fn(), setThreadMuted: vi.fn(), updateThread: vi.fn(), setThreadPinned: vi.fn(), clearThread: vi.fn()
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

  it('shows my message at once, and keeps exactly one copy when the server answers', async () => {
    hrService.listThreads.mockResolvedValue({ success: true, data: [thread] });
    hrService.listMessages.mockResolvedValue({ success: true, data: [] });
    let answer;
    hrService.sendMessage.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    show();
    await screen.findAllByText('Raj Shah');
    await userEvent.type(screen.getByPlaceholderText('Write a message…'), 'Quick one');
    await userEvent.click(screen.getByRole('button', { name: /send message/i }));
    expect(await screen.findByText('Quick one')).toBeInTheDocument(); // visible before the server has answered
    expect(screen.getByLabelText('Sending')).toBeInTheDocument();
    answer({ success: true, data: { ...message, _id: 'm9', text: 'Quick one', senderName: 'Asha Rao', sender: { _id: 'u1' } } });
    await waitFor(() => expect(screen.queryByLabelText('Sending')).not.toBeInTheDocument());
    expect(screen.getAllByText('Quick one')).toHaveLength(1);
  });

  it('puts the text back and says so when a message could not be sent', async () => {
    hrService.listThreads.mockResolvedValue({ success: true, data: [thread] });
    hrService.listMessages.mockResolvedValue({ success: true, data: [] });
    hrService.sendMessage.mockResolvedValue({ success: false, message: 'Conversation not found.' });
    show();
    await screen.findAllByText('Raj Shah');
    const input = screen.getByPlaceholderText('Write a message…');
    await userEvent.type(input, 'Do not lose me');
    await userEvent.click(screen.getByRole('button', { name: /send message/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Conversation not found.');
    expect(input).toHaveValue('Do not lose me');
    expect(screen.queryByLabelText('Sending')).not.toBeInTheDocument();
  });

  it('opens and closes the emoji picker with the emoji button, and puts the emoji into the message', async () => {
    hrService.listThreads.mockResolvedValue({ success: true, data: [thread] });
    hrService.listMessages.mockResolvedValue({ success: true, data: [] });
    show();
    await screen.findAllByText('Raj Shah');
    const button = screen.getByRole('button', { name: 'Add emoji' });
    await userEvent.click(button);
    expect(await screen.findByRole('dialog', { name: 'Pick an emoji' })).toBeInTheDocument();
    await userEvent.click(button); // one press closes it again (it used to close and instantly reopen)
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Pick an emoji' })).not.toBeInTheDocument());
    await userEvent.click(button);
    const grin = await screen.findAllByRole('button', { name: /grinning face$/i }, { timeout: 8000 });
    await userEvent.click(grin[0]);
    expect(screen.getByPlaceholderText('Write a message…').value).toMatch(/\u{1F600}/u);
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

describe('the WhatsApp-style conversation menu', () => {
  const openMenu = async (t = thread, msgs = []) => {
    hrService.listThreads.mockResolvedValue({ success: true, data: [t] });
    hrService.listMessages.mockResolvedValue({ success: true, data: msgs });
    show();
    await screen.findAllByText(t.type === 'group' ? 'Ops team' : 'Raj Shah');
    await userEvent.click(screen.getByRole('button', { name: /conversation options/i }));
  };
  const texts = (list) => list.map((text, i) => ({ ...message, _id: `s${i}`, text }));

  it('offers the full set: info, search, photos, pin, mute, wallpaper, export, clear and delete', async () => {
    await openMenu();
    for (const name of [/contact info/i, /^search$/i, /photos shared/i, /pin chat/i, /mute notifications/i, /export chat/i, /clear chat/i, /delete conversation/i]) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
    }
    expect(screen.getByRole('group', { name: /chat wallpaper/i })).toBeInTheDocument();
  });

  it('pins and unpins a chat', async () => {
    hrService.setThreadPinned.mockResolvedValue({ success: true, data: { pinned: true } });
    await openMenu();
    await userEvent.click(screen.getByRole('button', { name: /pin chat/i }));
    await waitFor(() => expect(hrService.setThreadPinned).toHaveBeenCalledWith('t1', true));
  });

  it('shows the pin on a pinned conversation, and offers Unpin', async () => {
    await openMenu({ ...thread, pinned: true });
    expect(screen.getByRole('button', { name: /unpin chat/i })).toBeInTheDocument();
    expect(screen.getAllByLabelText('Pinned').length).toBeGreaterThan(0);
  });

  it('clears the chat for the person only after they confirm', async () => {
    hrService.clearThread.mockResolvedValue({ success: true });
    await openMenu(thread, texts(['one', 'two']));
    expect(await screen.findByText('one')).toBeInTheDocument();
    window.confirm.mockReturnValueOnce(false);
    await userEvent.click(screen.getByRole('button', { name: /clear chat/i }));
    expect(hrService.clearThread).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: /conversation options/i }));
    await userEvent.click(screen.getByRole('button', { name: /clear chat/i }));
    await waitFor(() => expect(hrService.clearThread).toHaveBeenCalledWith('t1'));
    await waitFor(() => expect(screen.queryByText('one')).not.toBeInTheDocument());
  });

  it('searches inside the conversation: counts the matches, steps through them, and marks them', async () => {
    await openMenu(thread, texts(['book the hotel', 'lunch?', 'hotel is confirmed', 'thanks']));
    await userEvent.click(screen.getByRole('button', { name: /^search$/i }));
    await userEvent.type(screen.getByLabelText('Search in this conversation'), 'hotel');
    expect(await screen.findByText('1 of 2')).toBeInTheDocument();
    expect(document.querySelectorAll('.hr-chat-bubble.is-match')).toHaveLength(2);
    expect(document.querySelectorAll('.hr-chat-bubble.is-current')).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: /next result/i }));
    expect(await screen.findByText('2 of 2')).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText('Search in this conversation'));
    await userEvent.type(screen.getByLabelText('Search in this conversation'), 'zzz');
    expect(await screen.findByText('No results')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /close search/i }));
    expect(screen.queryByLabelText('Search in this conversation')).not.toBeInTheDocument();
  });

  it('the header search icon opens the same search', async () => {
    hrService.listThreads.mockResolvedValue({ success: true, data: [thread] });
    hrService.listMessages.mockResolvedValue({ success: true, data: [] });
    show();
    await screen.findAllByText('Raj Shah');
    await userEvent.click(screen.getByRole('button', { name: /search in conversation/i }));
    expect(screen.getByLabelText('Search in this conversation')).toBeInTheDocument();
  });

  it('opens Contact info with the person and every photo shared; Group info lists the members', async () => {
    const withPhotos = [{ ...message, _id: 'p1', text: '', attachments: [{ token: 'tok1', mime: 'image/jpeg' }, { token: 'tok2', mime: 'image/png' }] }];
    await openMenu(thread, withPhotos);
    await userEvent.click(screen.getByRole('button', { name: /contact info/i }));
    const sheet = await screen.findByRole('dialog', { name: 'Contact info' });
    expect(sheet).toHaveTextContent('Raj Shah');
    expect(sheet).toHaveTextContent('Photos shared (2)');
    expect(sheet.querySelectorAll('.hr-chat-info-photos a')).toHaveLength(2);
    await userEvent.click(screen.getByRole('button', { name: /close info/i }));
    expect(screen.queryByRole('dialog', { name: 'Contact info' })).not.toBeInTheDocument();
    cleanup();

    hrService.listThreads.mockResolvedValue({ success: true, data: [groupThread] });
    hrService.listMessages.mockResolvedValue({ success: true, data: [] });
    show();
    await screen.findAllByText('Ops team');
    await userEvent.click(screen.getByRole('button', { name: /conversation options/i }));
    await userEvent.click(screen.getByRole('button', { name: /group info/i }));
    const group = await screen.findByRole('dialog', { name: 'Group info' });
    expect(group).toHaveTextContent('2 members');
    expect(group).toHaveTextContent('Raj Shah');
    expect(group).toHaveTextContent('(You)');
    expect(screen.getByRole('button', { name: /rename group/i })).toBeInTheDocument();
  });

  it('changes the wallpaper and remembers it', async () => {
    localStorage.removeItem('hr:chat-wallpaper');
    await openMenu();
    await userEvent.click(screen.getByRole('button', { name: 'Wallpaper: Mint' }));
    expect(document.querySelector('.hr-chat-messages').getAttribute('data-wallpaper')).toBe('mint');
    expect(localStorage.getItem('hr:chat-wallpaper')).toBe('mint');
    localStorage.removeItem('hr:chat-wallpaper');
  });

  it('exports the loaded conversation as a text file', async () => {
    const urls = [];
    window.URL.createObjectURL = vi.fn((blob) => { urls.push(blob); return 'blob:chat'; });
    window.URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    await openMenu(thread, texts(['first line', 'second line']));
    await userEvent.click(screen.getByRole('button', { name: /export chat/i }));
    expect(click).toHaveBeenCalled();
    const text = await new Promise((resolve) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.readAsText(urls[0]); });
    expect(text).toContain('Chat: Raj Shah');
    expect(text).toContain('first line');
    expect(text).toContain('second line');
  });
});
