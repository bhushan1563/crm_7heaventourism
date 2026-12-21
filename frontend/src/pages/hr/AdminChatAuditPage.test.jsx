import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const h = vi.hoisted(() => ({ user: { _id: 'admin1', firstName: 'Admin', lastName: 'User', role: 'Admin' } }));
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: h.user }) }));
vi.mock('../../services/api', () => ({ getErrorMessage: (e, fallback) => e?.message || fallback, default: {} }));
vi.mock('../../services/hrService', () => ({
  default: { adminListThreads: vi.fn(), adminListMessages: vi.fn() }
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

describe('a non-admin', () => {
  it('is told the page is for administrators', async () => {
    h.user = { _id: 'u1', firstName: 'Asha', lastName: 'Rao', role: 'Sales' };
    show();
    expect(await screen.findByText(/for administrators only/)).toBeInTheDocument();
    expect(hrService.adminListThreads).not.toHaveBeenCalled();
  });
});
