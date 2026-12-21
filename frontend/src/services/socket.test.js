import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ io: vi.fn() }));
vi.mock('socket.io-client', () => ({ io: h.io }));
vi.mock('./api', () => ({ API_ORIGIN: '' }));

import { disconnectSocket, getSocket } from './socket';

const fake = () => ({ connected: false, disconnect: vi.fn(), on: vi.fn(), off: vi.fn() });

beforeEach(() => {
  disconnectSocket();
  h.io.mockReset();
  h.io.mockImplementation(() => fake());
});

describe('the shared live-update socket', () => {
  it('hands every component that asks at the same moment the SAME socket, without closing it', async () => {
    const [a, b, c, d, e] = await Promise.all([1, 2, 3, 4, 5].map(() => getSocket('tok')));
    expect(h.io).toHaveBeenCalledTimes(1);
    expect(new Set([a, b, c, d, e]).size).toBe(1);
    expect(a.disconnect).not.toHaveBeenCalled();
  });

  it('keeps using the socket while it is still (re)connecting', async () => {
    const first = await getSocket('tok');
    first.connected = false;
    expect(await getSocket('tok')).toBe(first);
    expect(h.io).toHaveBeenCalledTimes(1);
  });

  it('opens a fresh connection for a different person and closes the old one', async () => {
    const first = await getSocket('tok1');
    const second = await getSocket('tok2');
    expect(second).not.toBe(first);
    expect(first.disconnect).toHaveBeenCalled();
  });

  it('is null without a token', async () => {
    expect(await getSocket('')).toBeNull();
  });
});
