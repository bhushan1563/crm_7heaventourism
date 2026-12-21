import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const h = vi.hoisted(() => ({ user: { _id: 'u1', firstName: 'Asha', lastName: 'Rao' }, token: 'tok', navigate: vi.fn() }));
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, useNavigate: () => h.navigate };
});
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: h.user, token: h.token }) }));
vi.mock('../../services/socket', () => ({ getSocket: vi.fn(() => null) }));
vi.mock('../../services/hrService', () => ({
  default: { listThreads: vi.fn(), listMessages: vi.fn(), sendMessage: vi.fn(), markThreadRead: vi.fn() }
}));

import hrService from '../../services/hrService';
import HrChatWidget from './HrChatWidget';

const show = () => render(<MemoryRouter><HrChatWidget /></MemoryRouter>);

const thread = { _id: 't1', type: 'direct', participants: [{ _id: 'u1', firstName: 'Asha', lastName: 'Rao' }, { _id: 'u2', firstName: 'Raj', lastName: 'Shah' }], lastMessagePreview: 'Hi', unreadCount: 2 };

beforeEach(() => {
  for (const fn of Object.values(hrService)) fn.mockReset();
  hrService.markThreadRead.mockResolvedValue({ success: true });
});
afterEach(cleanup);

describe('the floating chat widget', () => {
  it('shows an unread badge and opens the thread list', async () => {
    hrService.listThreads.mockResolvedValue({ success: true, data: [thread] });
    show();
    await waitFor(() => expect(screen.getByLabelText(/2 unread/)).toBeInTheDocument());
    await userEvent.click(screen.getByLabelText(/2 unread/));
    expect(await screen.findByText('Raj Shah')).toBeInTheDocument();
  });

  it('opens a conversation and sends a message', async () => {
    hrService.listThreads.mockResolvedValue({ success: true, data: [thread] });
    hrService.listMessages.mockResolvedValue({ success: true, data: [] });
    hrService.sendMessage.mockResolvedValue({ success: true, data: { _id: 'm1', thread: 't1', sender: { _id: 'u1' }, senderName: 'Asha Rao', text: 'Hello', createdAt: new Date().toISOString() } });
    show();
    await userEvent.click(await screen.findByLabelText(/2 unread/));
    await userEvent.click(await screen.findByText('Raj Shah'));
    await waitFor(() => expect(hrService.markThreadRead).toHaveBeenCalledWith('t1'));
    const input = await screen.findByPlaceholderText('Write a message…');
    await userEvent.type(input, 'Hello');
    await userEvent.click(screen.getByRole('button', { name: /send message/i }));
    await waitFor(() => expect(hrService.sendMessage).toHaveBeenCalledWith('t1', { text: 'Hello' }));
  });
});
