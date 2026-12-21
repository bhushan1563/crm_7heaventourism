import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./notificationService', () => ({ default: { subscribePush: vi.fn(async () => ({ success: true })), unsubscribePush: vi.fn(async () => ({ success: true })) } }));
import notificationService from './notificationService';
import { disableBrowserPush, enableBrowserPush, getPushState, needsIosInstall } from './webPush';

const setUA = (ua) => Object.defineProperty(window.navigator, 'userAgent', { value: ua, configurable: true });
const originalUA = window.navigator.userAgent;

beforeEach(() => { vi.clearAllMocks(); });
afterEach(() => {
  setUA(originalUA);
  delete window.Notification;
  delete navigator.serviceWorker;
});

describe('web push state', () => {
  it('says unsupported when the browser has no notifications', async () => {
    expect((await getPushState()).state).toBe('unsupported');
    expect(await enableBrowserPush()).toBe(false);
  });

  it('asks an iPhone Safari tab to install the app first, and never asks for permission there', async () => {
    setUA('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1');
    expect(needsIosInstall()).toBe(true);
    expect((await getPushState()).state).toBe('install');
    window.Notification = { permission: 'default', requestPermission: vi.fn() };
    expect(await enableBrowserPush()).toBe(false);
    expect(window.Notification.requestPermission).not.toHaveBeenCalled();
  });

  it('reports a blocked permission and does not ask again', async () => {
    window.Notification = { permission: 'denied', requestPermission: vi.fn() };
    Object.defineProperty(navigator, 'serviceWorker', { value: { getRegistration: async () => undefined }, configurable: true });
    expect((await getPushState()).state).toBe('blocked');
    expect(await enableBrowserPush()).toBe(false);
    expect(window.Notification.requestPermission).not.toHaveBeenCalled();
  });

  it('turning a device off drops the local subscription and tells the server', async () => {
    const unsubscribe = vi.fn(async () => true);
    Object.defineProperty(navigator, 'serviceWorker', {
      value: { getRegistration: async () => ({ pushManager: { getSubscription: async () => ({ endpoint: 'https://push.test/x', unsubscribe }) } }) },
      configurable: true
    });
    expect(await disableBrowserPush()).toBe(true);
    expect(unsubscribe).toHaveBeenCalled();
    expect(notificationService.unsubscribePush).toHaveBeenCalledWith('https://push.test/x');
  });
});
