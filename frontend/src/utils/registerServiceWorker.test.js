import { afterEach, describe, expect, it, vi } from 'vitest';
import { registerServiceWorker } from './registerServiceWorker';

afterEach(() => { vi.restoreAllMocks(); delete navigator.serviceWorker; });

describe('registerServiceWorker', () => {
  it('registers /sw.js in production when the browser supports it', () => {
    const register = vi.fn().mockResolvedValue({});
    Object.defineProperty(navigator, 'serviceWorker', { value: { register }, configurable: true });
    expect(registerServiceWorker({ PROD: true })).toBe(true);
    expect(register).toHaveBeenCalledWith('/sw.js'); // jsdom's document is already loaded, so it registers at once
  });

  it('does nothing while developing, or in a browser without service workers', () => {
    const register = vi.fn().mockResolvedValue({});
    Object.defineProperty(navigator, 'serviceWorker', { value: { register }, configurable: true });
    expect(registerServiceWorker({ PROD: false })).toBe(false);
    expect(register).not.toHaveBeenCalled();
    delete navigator.serviceWorker;
    expect(registerServiceWorker({ PROD: true })).toBe(false);
  });

  it('never throws when registering fails', async () => {
    const register = vi.fn().mockRejectedValue(new Error('blocked'));
    Object.defineProperty(navigator, 'serviceWorker', { value: { register }, configurable: true });
    expect(() => registerServiceWorker({ PROD: true })).not.toThrow();
    await Promise.resolve();
  });
});
