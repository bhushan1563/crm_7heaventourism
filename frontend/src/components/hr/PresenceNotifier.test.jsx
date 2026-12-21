import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, waitFor } from '@testing-library/react';

const h = vi.hoisted(() => ({ showToast: vi.fn(), handlers: {}, system: vi.fn() }));
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ token: 't', user: { _id: 'me' } }) }));
vi.mock('../../context/ToastContext', () => ({ useToast: () => ({ showToast: h.showToast }) }));
vi.mock('../../services/socket', () => ({ getSocket: async () => ({ on: (n, f) => { h.handlers[n] = f; }, off: () => {} }) }));
vi.mock('../../services/webPush', () => ({ showSystemNotification: (...a) => h.system(...a) }));
vi.mock('../../services/hrService', () => ({
  default: {
    listThreads: vi.fn(async () => ({
      success: true,
      data: [
        { _id: 't1', type: 'direct', participants: [{ _id: 'me', firstName: 'Me', lastName: 'X' }, { _id: 'raj', firstName: 'Raj', lastName: 'Shah' }] },
        { _id: 't2', type: 'direct', muted: true, participants: [{ _id: 'me' }, { _id: 'quiet', firstName: 'Quiet', lastName: 'One' }] }
      ]
    }))
  }
}));

import PresenceNotifier from './PresenceNotifier';

const mount = async () => {
  render(<PresenceNotifier />);
  await waitFor(() => expect(h.handlers['presence:online']).toBeTypeOf('function'));
  await act(async () => { await new Promise((r) => setTimeout(r, 20)); }); // let the contact list load
};
const setVisibility = (v) => Object.defineProperty(document, 'visibilityState', { value: v, configurable: true });

beforeEach(() => { h.showToast.mockReset(); h.system.mockReset(); h.handlers = {}; localStorage.clear(); setVisibility('visible'); });
afterEach(() => { cleanup; setVisibility('visible'); });

describe('"is online" alerts', () => {
  it('shows a toast when someone from my conversations comes online', async () => {
    await mount();
    act(() => h.handlers['presence:online']({ userId: 'raj' }));
    expect(h.showToast).toHaveBeenCalledWith('Raj Shah is online', 'info');
  });

  it('says nothing for strangers, muted conversations, or me', async () => {
    await mount();
    act(() => { h.handlers['presence:online']({ userId: 'stranger' }); h.handlers['presence:online']({ userId: 'quiet' }); h.handlers['presence:online']({ userId: 'me' }); });
    expect(h.showToast).not.toHaveBeenCalled();
  });

  it('does not repeat the same person within ten minutes', async () => {
    await mount();
    act(() => { h.handlers['presence:online']({ userId: 'raj' }); h.handlers['presence:online']({ userId: 'raj' }); });
    expect(h.showToast).toHaveBeenCalledTimes(1);
  });

  it('uses a system notification when the app is in the background', async () => {
    await mount();
    setVisibility('hidden');
    act(() => h.handlers['presence:online']({ userId: 'raj' }));
    expect(h.showToast).not.toHaveBeenCalled();
    expect(h.system).toHaveBeenCalledWith(expect.objectContaining({ title: 'Raj Shah is online', link: '/hr/chat' }));
  });

  it('is silent when the person switched it off', async () => {
    localStorage.setItem('hr:presence-alerts', 'off');
    await mount();
    act(() => h.handlers['presence:online']({ userId: 'raj' }));
    expect(h.showToast).not.toHaveBeenCalled();
    expect(h.system).not.toHaveBeenCalled();
  });
});
