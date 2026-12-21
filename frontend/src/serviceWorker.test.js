import { beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

// Runs the real public/sw.js (the push service worker) against a fake worker environment, to check when it shows a system
// notification and when it stays quiet.
const source = fs.readFileSync(path.resolve(__dirname, '../public/sw.js'), 'utf8');

let listeners;
let windows;
let self;

const boot = () => {
  listeners = {};
  self = {
    addEventListener: (type, fn) => { listeners[type] = fn; },
    skipWaiting: vi.fn(),
    clients: { claim: vi.fn(), matchAll: vi.fn(async () => windows), openWindow: vi.fn(async () => ({})) },
    registration: { showNotification: vi.fn(async () => undefined) }
  };
  vm.runInNewContext(source, { self, Date });
};
const fire = async (type, event) => {
  const waits = [];
  listeners[type]({ ...event, waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
};
const push = (payload) => fire('push', { data: { json: () => { if (payload instanceof Error) throw payload; return payload; } } });
const win = (over = {}) => ({ visibilityState: 'hidden', focused: false, focus: vi.fn(async () => undefined), postMessage: vi.fn(), navigate: vi.fn(), ...over });

const message = { title: 'New message from Asha', body: 'Are you free for a call?', link: '/hr/chat/t1', tag: '/hr/chat/t1', notificationId: 'n1', type: 'chat_message' };

beforeEach(() => { windows = []; boot(); });

describe('the push service worker', () => {
  it('takes over at once so a new version is never stuck waiting', () => {
    expect(listeners.install).toBeTypeOf('function');
    expect(listeners.activate).toBeTypeOf('function');
  });

  it('shows a system notification when the app is closed (no window open)', async () => {
    await push(message);
    expect(self.registration.showNotification).toHaveBeenCalledTimes(1);
    const [title, options] = self.registration.showNotification.mock.calls[0];
    expect(title).toBe('New message from Asha');
    expect(options).toMatchObject({ body: 'Are you free for a call?', tag: '/hr/chat/t1', renotify: true, data: { link: '/hr/chat/t1', notificationId: 'n1' } });
    expect(options.actions).toEqual([{ action: 'open', title: 'Open' }]);
    expect(options.vibrate).toEqual([120, 60, 120]); // the phone buzz
  });

  it('shows it when the app is open but in the background (another tab, minimised, phone locked)', async () => {
    windows = [win({ visibilityState: 'hidden' }), win({ visibilityState: 'visible', focused: false })];
    await push(message);
    expect(self.registration.showNotification).toHaveBeenCalledTimes(1);
    windows.forEach((w) => expect(w.postMessage).not.toHaveBeenCalled());
  });

  it('stays quiet when the app is in front (the live connection already showed it), and tells the page instead', async () => {
    const front = win({ visibilityState: 'visible', focused: true });
    windows = [win(), front];
    await push(message);
    expect(self.registration.showNotification).not.toHaveBeenCalled();
    expect(front.postMessage).toHaveBeenCalledWith({ type: 'push-received', payload: expect.objectContaining({ title: 'New message from Asha' }) });
  });

  it('replaces the earlier notification of the same conversation instead of stacking (same tag)', async () => {
    await push(message);
    await push({ ...message, body: 'Hello?' });
    const tags = self.registration.showNotification.mock.calls.map((c) => c[1].tag);
    expect(new Set(tags).size).toBe(1);
  });

  it('still shows something sensible when the push has no usable payload', async () => {
    await push(new Error('not json'));
    expect(self.registration.showNotification).toHaveBeenCalledTimes(1);
    expect(self.registration.showNotification.mock.calls[0][0]).toBe('7Heaven HR');
    expect(self.registration.showNotification.mock.calls[0][1].data.link).toBe('/hr');
  });

  describe('tapping the notification', () => {
    const tap = (link) => ({ notification: { close: vi.fn(), data: link ? { link, notificationId: 'n1' } : {} } });

    it('focuses the open app and sends it to the conversation', async () => {
      const open = win();
      windows = [open];
      const event = tap('/hr/chat/t1');
      await fire('notificationclick', event);
      expect(event.notification.close).toHaveBeenCalled();
      expect(open.focus).toHaveBeenCalled();
      expect(open.postMessage).toHaveBeenCalledWith({ type: 'navigate', link: '/hr/chat/t1', notificationId: 'n1' });
      expect(self.clients.openWindow).not.toHaveBeenCalled();
    });

    it('opens the app at the conversation when it was closed', async () => {
      await fire('notificationclick', tap('/hr/chat/t1'));
      expect(self.clients.openWindow).toHaveBeenCalledWith('/hr/chat/t1');
    });

    it('falls back to the HR home when the notification has no link', async () => {
      await fire('notificationclick', tap(null));
      expect(self.clients.openWindow).toHaveBeenCalledWith('/hr');
    });
  });
});
