import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const h = vi.hoisted(() => ({ user: { _id: 'admin1', firstName: 'Admin', lastName: 'User', role: 'Admin' } }));
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: h.user }) }));
vi.mock('../../context/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock('../../services/api', () => ({ getErrorMessage: (e, fallback) => e?.message || fallback, default: {} }));
vi.mock('../../services/hrService', () => ({
  default: { adminListThreads: vi.fn(), adminListMessages: vi.fn(), adminDeleteThread: vi.fn(), adminDeleteMessage: vi.fn() }
}));

import hrService from '../../services/hrService';
import AdminChatAuditPage from './AdminChatAuditPage';

const show = () => render(<MemoryRouter><AdminChatAuditPage /></MemoryRouter>);

const thread = { _id: 't1', type: 'direct', participants: [{ firstName: 'Asha', lastName: 'Rao' }, { firstName: 'Raj', lastName: 'Shah' }], lastMessagePreview: 'Hi' };
const message = { _id: 'm1', senderName: 'Asha Rao', text: 'Hello Raj', createdAt: new Date().toISOString() };

beforeEach(() => {
  for (const fn of Object.values(hrService)) fn.mockReset();
  h.user = { _id: 'admin1', firstName: 'Admin', lastName: 'User', role: 'Admin' };
});
afterEach(cleanup);

describe('an Admin', () => {
  it('lists every conversation and shows decrypted messages when one is opened', async () => {
    hrService.adminListThreads.mockResolvedValue({ success: true, data: [thread] });
    hrService.adminListMessages.mockResolvedValue({ success: true, data: [message] });
    show();
    expect(await screen.findByText('Asha Rao & Raj Shah')).toBeInTheDocument();
    await userEvent.click(screen.getByText('Asha Rao & Raj Shah'));
    await waitFor(() => expect(hrService.adminListMessages).toHaveBeenCalledWith('t1'));
    expect(await screen.findByText('Hello Raj')).toBeInTheDocument();
  });
});

describe('an Admin deleting from the audit', () => {
  const open = async () => {
    hrService.adminListThreads.mockResolvedValue({ success: true, data: [thread] });
    hrService.adminListMessages.mockResolvedValue({ success: true, data: [message] });
    show();
    await userEvent.click(await screen.findByText('Asha Rao & Raj Shah'));
    await screen.findByText('Hello Raj');
  };

  it('deletes a whole conversation only after confirming', async () => {
    hrService.adminDeleteThread.mockResolvedValue({ success: true, message: 'Conversation deleted (1 message).' });
    await open();
    await userEvent.click(screen.getByRole('button', { name: /Delete conversation/ }));
    expect(hrService.adminDeleteThread).not.toHaveBeenCalled(); // a question first
    await userEvent.click(screen.getByRole('button', { name: 'Yes, delete' }));
    await waitFor(() => expect(hrService.adminDeleteThread).toHaveBeenCalledWith('t1'));
    await waitFor(() => expect(screen.queryByText('Asha Rao & Raj Shah')).not.toBeInTheDocument());
  });

  it('can say no, and nothing is deleted', async () => {
    await open();
    await userEvent.click(screen.getByRole('button', { name: /Delete conversation/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(hrService.adminDeleteThread).not.toHaveBeenCalled();
    expect(screen.getByText('Hello Raj')).toBeInTheDocument();
  });

  it('deletes a single message', async () => {
    hrService.adminDeleteMessage.mockResolvedValue({ success: true, message: 'Message deleted.' });
    await open();
    await userEvent.click(screen.getByRole('button', { name: 'Delete this message permanently' }));
    await userEvent.click(screen.getByRole('button', { name: 'Yes, delete' }));
    await waitFor(() => expect(hrService.adminDeleteMessage).toHaveBeenCalledWith('t1', 'm1'));
    await waitFor(() => expect(screen.queryByText('Hello Raj')).not.toBeInTheDocument());
  });
});

describe('an Admin on a phone', () => {
  const originalMatchMedia = window.matchMedia;
  beforeEach(() => {
    window.matchMedia = (query) => ({ matches: true, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
  });
  afterEach(() => { window.matchMedia = originalMatchMedia; });

  it('sees the conversation list first, then one conversation full-screen with a way back', async () => {
    hrService.adminListThreads.mockResolvedValue({ success: true, data: [thread] });
    hrService.adminListMessages.mockResolvedValue({ success: true, data: [message] });
    const { container } = show();
    expect(await screen.findByText('Asha Rao & Raj Shah')).toBeInTheDocument();
    const layout = container.querySelector('.hr-chat-audit-layout');
    expect(layout.classList.contains('is-chat-open')).toBe(false); // list only
    await userEvent.click(screen.getByText('Asha Rao & Raj Shah'));
    expect(await screen.findByText('Hello Raj')).toBeInTheDocument(); // the chat itself is on screen
    expect(layout.classList.contains('is-chat-open')).toBe(true);
    await userEvent.click(screen.getByRole('button', { name: 'Back to conversations' }));
    expect(layout.classList.contains('is-chat-open')).toBe(false);
    expect(screen.queryByText('Hello Raj')).not.toBeInTheDocument();
    expect(screen.getByText('Asha Rao & Raj Shah')).toBeInTheDocument();
  });
});

describe('a non-admin', () => {
  it('is told the page is for administrators', async () => {
    h.user = { _id: 'u1', firstName: 'Asha', lastName: 'Rao', role: 'Sales' };
    show();
    expect(await screen.findByText(/for administrators only/)).toBeInTheDocument();
    expect(hrService.adminListThreads).not.toHaveBeenCalled();
  });
});
