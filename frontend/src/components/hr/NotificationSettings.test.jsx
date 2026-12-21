import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const h = vi.hoisted(() => ({ state: { state: 'off', pushCapable: true } }));
vi.mock('../../services/webPush', () => ({
  getPushState: vi.fn(async () => h.state),
  enableBrowserPush: vi.fn(async () => true),
  disableBrowserPush: vi.fn(async () => true)
}));
vi.mock('../../services/socket', () => ({ getSocketState: () => ({ connected: true, transport: 'websocket', error: '' }) }));
vi.mock('../../services/notificationService', () => ({
  default: {
    getPrefs: vi.fn(async () => ({ success: true, data: { pushAvailable: true, hidePreview: false, devices: 1 } })),
    updatePrefs: vi.fn(async () => ({ success: true })),
    testPush: vi.fn(async () => ({ success: true, message: 'Test sent to 1 device.' }))
  }
}));

import { enableBrowserPush, disableBrowserPush } from '../../services/webPush';
import notificationService from '../../services/notificationService';
import NotificationSettings from './NotificationSettings';

beforeEach(() => { vi.clearAllMocks(); });
afterEach(cleanup);

describe('notification settings', () => {
  it('asks for permission only when the button is pressed', async () => {
    h.state = { state: 'off', pushCapable: true };
    render(<NotificationSettings />);
    expect(await screen.findByText('Notifications are off')).toBeInTheDocument();
    expect(enableBrowserPush).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Turn on notifications' }));
    await waitFor(() => expect(enableBrowserPush).toHaveBeenCalledTimes(1));
  });

  it('when on: sends a test and can turn this device off', async () => {
    h.state = { state: 'on', pushCapable: true };
    render(<NotificationSettings />);
    await userEvent.click(await screen.findByRole('button', { name: 'Send test notification' }));
    expect(await screen.findByText('Test sent to 1 device.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Turn off on this device' }));
    await waitFor(() => expect(disableBrowserPush).toHaveBeenCalled());
  });

  it('explains a blocked permission and offers no permission request', async () => {
    h.state = { state: 'blocked', pushCapable: true };
    render(<NotificationSettings />);
    expect(await screen.findByText('Blocked in your browser')).toBeInTheDocument();
    expect(screen.getByText(/site settings/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Turn on notifications' })).not.toBeInTheDocument();
  });

  it('gives the Home Screen steps on an iPhone browser tab', async () => {
    h.state = { state: 'install', pushCapable: false };
    render(<NotificationSettings />);
    expect(await screen.findByText(/Add to Home Screen/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Turn on notifications' })).not.toBeInTheDocument();
  });

  it('offers to turn it on again when the subscription has expired', async () => {
    h.state = { state: 'inactive', pushCapable: true };
    render(<NotificationSettings />);
    expect(await screen.findByText(/subscription expired/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Turn on notifications' })).toBeInTheDocument();
  });

  it('saves the hide-previews choice', async () => {
    h.state = { state: 'on', pushCapable: true };
    render(<NotificationSettings />);
    await userEvent.click(await screen.findByRole('checkbox', { name: /hide who wrote/i }));
    await waitFor(() => expect(notificationService.updatePrefs).toHaveBeenCalledWith({ hidePreview: true }));
  });
});
