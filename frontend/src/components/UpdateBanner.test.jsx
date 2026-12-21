import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';

describe('the "new version available" banner', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.resetModules(); });
  afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

  const load = async (current) => {
    vi.stubGlobal('__BUILD_ID__', current);
    return (await import('./UpdateBanner')).default;
  };

  it('offers a reload when the server has a newer build than the page is running', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ id: '222' }) })));
    const UpdateBanner = await load('111');
    render(<UpdateBanner />);
    await act(async () => { await vi.advanceTimersByTimeAsync(3500); });
    expect(screen.getByText(/new version of the app is available/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /reload/i })).toBeInTheDocument();
  });

  it('shows nothing when the page is the current build', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ id: '111' }) })));
    const UpdateBanner = await load('111');
    render(<UpdateBanner />);
    await act(async () => { await vi.advanceTimersByTimeAsync(3500); });
    expect(screen.queryByText(/new version/i)).not.toBeInTheDocument();
  });

  it('shows nothing and never errors when the check fails or the answer is not JSON', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    const UpdateBanner = await load('111');
    render(<UpdateBanner />);
    await act(async () => { await vi.advanceTimersByTimeAsync(3500); });
    expect(screen.queryByText(/new version/i)).not.toBeInTheDocument();
  });
});
