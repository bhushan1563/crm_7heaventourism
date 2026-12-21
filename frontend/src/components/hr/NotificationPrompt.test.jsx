import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const h = vi.hoisted(() => ({ showToast: vi.fn(), supported: true, permission: 'default', ios: false, enable: vi.fn(async () => true) }));
vi.mock('../../context/ToastContext', () => ({ useToast: () => ({ showToast: h.showToast }) }));
vi.mock('../../services/webPush', () => ({
  isNotificationSupported: () => h.supported,
  notificationPermission: () => h.permission,
  needsIosInstall: () => h.ios,
  enableBrowserPush: (...a) => h.enable(...a)
}));

import NotificationPrompt from './NotificationPrompt';

beforeEach(() => { localStorage.clear(); h.supported = true; h.permission = 'default'; h.ios = false; h.enable.mockClear(); h.enable.mockResolvedValue(true); h.showToast.mockReset(); });
afterEach(cleanup);

describe('the notification invitation', () => {
  it('appears while the browser has not been asked, and asks only when the button is pressed', async () => {
    render(<NotificationPrompt />);
    expect(screen.getByText(/Get a popup when someone messages you/)).toBeInTheDocument();
    expect(h.enable).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Turn on' }));
    await waitFor(() => expect(h.enable).toHaveBeenCalledTimes(1));
    expect(screen.queryByText(/Get a popup/)).not.toBeInTheDocument();
    expect(h.showToast).toHaveBeenCalledWith(expect.stringContaining('Notifications are on'), 'success');
  });

  it('"Not now" hides it for a few days', async () => {
    const { unmount } = render(<NotificationPrompt />);
    await userEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(screen.queryByText(/Get a popup/)).not.toBeInTheDocument();
    unmount();
    render(<NotificationPrompt />);
    expect(screen.queryByText(/Get a popup/)).not.toBeInTheDocument();
  });

  it('is not shown once allowed, once blocked, or where notifications are unsupported', () => {
    h.permission = 'granted';
    const a = render(<NotificationPrompt />); expect(a.container).toBeEmptyDOMElement(); a.unmount();
    h.permission = 'denied';
    const b = render(<NotificationPrompt />); expect(b.container).toBeEmptyDOMElement(); b.unmount();
    h.permission = 'default'; h.supported = false;
    const c = render(<NotificationPrompt />); expect(c.container).toBeEmptyDOMElement();
  });

  it('on an iPhone browser tab explains Add to Home Screen instead of asking', () => {
    h.ios = true; h.supported = false;
    render(<NotificationPrompt />);
    expect(screen.getByText(/Add to Home Screen/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Turn on' })).not.toBeInTheDocument();
  });
});
