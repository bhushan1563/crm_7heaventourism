import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';

const h = vi.hoisted(() => ({ state: { connected: true, transport: '', error: '' }, connect: vi.fn() }));
vi.mock('../services/socket', () => ({
  getSocketState: () => h.state,
  getSocket: async () => ({ connected: false, connect: h.connect })
}));

import { useLiveStatus } from './useLiveStatus';

beforeEach(() => { vi.useFakeTimers(); h.state = { connected: true, transport: 'polling', error: '' }; h.connect.mockReset(); });
afterEach(() => vi.useRealTimers());

describe('live connection status', () => {
  it('is quiet while connected', () => {
    const { result } = renderHook(() => useLiveStatus('t'));
    act(() => { vi.advanceTimersByTime(10000); });
    expect(result.current.down).toBe(false);
  });

  it('does not flash a warning for a short reconnect, but reports it (with the reason) after 6 seconds', () => {
    h.state = { connected: false, transport: '', error: 'websocket error' };
    const { result } = renderHook(() => useLiveStatus('t'));
    act(() => { vi.advanceTimersByTime(4000); });
    expect(result.current.down).toBe(false);
    act(() => { vi.advanceTimersByTime(4000); });
    expect(result.current.down).toBe(true);
    expect(result.current.error).toBe('websocket error');
  });

  it('clears the warning as soon as the connection is back, and Retry reconnects', async () => {
    h.state = { connected: false, transport: '', error: 'xhr poll error' };
    const { result } = renderHook(() => useLiveStatus('t'));
    act(() => { vi.advanceTimersByTime(9000); });
    expect(result.current.down).toBe(true);
    await act(async () => { result.current.retry(); await Promise.resolve(); });
    expect(h.connect).toHaveBeenCalled();
    h.state = { connected: true, transport: 'polling', error: '' };
    act(() => { vi.advanceTimersByTime(2500); });
    expect(result.current.down).toBe(false);
  });
});
