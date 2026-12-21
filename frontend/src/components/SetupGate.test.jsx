import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const h = vi.hoisted(() => ({
  auth: true, mobile: true, ios: false, android: false, installed: false, installEvent: null,
  push: 'off', loc: 'default',
  enablePush: vi.fn(), askLoc: vi.fn(), prompt: vi.fn(async () => true)
}));
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ isAuthenticated: h.auth }) }));
vi.mock('../services/api', () => ({ API_ORIGIN: 'https://crm.test' }));
vi.mock('../services/webPush', () => ({
  getPushState: async () => ({ state: h.push }),
  enableBrowserPush: (...a) => { h.enablePush(...a); h.push = 'on'; return Promise.resolve(true); },
  refreshBrowserPush: async () => true
}));
vi.mock('../utils/devicePermissions', () => ({
  getLocationState: async () => h.loc,
  askForLocation: () => { h.askLoc(); h.loc = 'granted'; return Promise.resolve('granted'); }
}));
vi.mock('../utils/installPrompt', () => ({
  getInstallEvent: () => h.installEvent, onInstallEvent: () => () => {}, promptInstall: (...a) => h.prompt(...a),
  isIos: () => h.ios, isAndroid: () => h.android, isInstalledApp: () => h.installed, isMobileDevice: () => h.mobile
}));
vi.mock('../assets/logo.webp', () => ({ default: 'logo.webp' }));

import SetupGate from './SetupGate';

beforeEach(() => {
  Object.assign(h, { auth: true, mobile: true, ios: false, android: false, installed: false, installEvent: null, push: 'off', loc: 'default' });
  h.enablePush.mockClear(); h.askLoc.mockClear(); h.prompt.mockClear();
  sessionStorage.clear();
});
afterEach(cleanup);

describe('the first-open setup screen', () => {
  it('is for signed-in phones only', async () => {
    h.mobile = false;
    const a = render(<SetupGate />);
    await new Promise((r) => setTimeout(r, 30));
    expect(a.container).toBeEmptyDOMElement();
    a.unmount();
    h.mobile = true; h.auth = false;
    const b = render(<SetupGate />);
    await new Promise((r) => setTimeout(r, 30));
    expect(b.container).toBeEmptyDOMElement();
  });

  it('asks for both permissions on a button press while allowing the user to Continue at any time', async () => {
    render(<SetupGate />);
    expect(await screen.findByText('Set up 7Heaven on your phone')).toBeInTheDocument();
    expect(h.enablePush).not.toHaveBeenCalled();
    expect(h.askLoc).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /answer the questions/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled();

    await userEvent.click(screen.getByRole('button', { name: 'Allow notifications' }));
    await waitFor(() => expect(h.enablePush).toHaveBeenCalledTimes(1));
    expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled();

    await userEvent.click(screen.getByRole('button', { name: 'Allow location' }));
    await waitFor(() => expect(h.askLoc).toHaveBeenCalledTimes(1));
    // everything allowed: the screen has nothing left to ask, so it goes away on its own
    await waitFor(() => expect(screen.queryByText('Set up 7Heaven on your phone')).not.toBeInTheDocument());
  });

  it('lets the user Continue before answering the permission prompts, and asks again next open', async () => {
    render(<SetupGate />);
    expect(await screen.findByText('Set up 7Heaven on your phone')).toBeInTheDocument();
    expect(screen.getByText(/ask again next time you open the app/i)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(screen.queryByText('Set up 7Heaven on your phone')).not.toBeInTheDocument();
    cleanup();
    sessionStorage.clear();
    render(<SetupGate />);
    expect(await screen.findByText('Set up 7Heaven on your phone')).toBeInTheDocument();
  });

  it('does not appear when both are already allowed', async () => {
    h.push = 'on'; h.loc = 'granted';
    const { container } = render(<SetupGate />);
    await new Promise((r) => setTimeout(r, 40));
    expect(container).toBeEmptyDOMElement();
  });

  it('skips the location step when an Admin has switched location tracking off', async () => {
    h.loc = 'off';
    render(<SetupGate />);
    await screen.findByText('Set up 7Heaven on your phone');
    expect(screen.queryByRole('button', { name: 'Allow location' })).not.toBeInTheDocument();
  });

  it('a refused permission does not lock anyone out: it explains how to change it and lets them continue, then asks again next open', async () => {
    h.push = 'blocked'; h.loc = 'denied';
    render(<SetupGate />);
    expect(await screen.findByText(/Notifications are blocked/)).toBeInTheDocument();
    expect(screen.getByText(/Location is blocked/)).toBeInTheDocument();
    expect(screen.getByText(/ask again next time you open the app/i)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(screen.queryByText('Set up 7Heaven on your phone')).not.toBeInTheDocument();
    cleanup();
    // same browser session: it stays away; a new session (new open of the app) shows it again
    const again = render(<SetupGate />);
    await new Promise((r) => setTimeout(r, 40));
    expect(again.container).toBeEmptyDOMElement();
    again.unmount();
    sessionStorage.clear();
    render(<SetupGate />);
    expect(await screen.findByText('Set up 7Heaven on your phone')).toBeInTheDocument();
  });

  it('offers to install: the install button on Android Chrome, Add to Home Screen steps on iPhone, nothing once installed', async () => {
    h.android = true; h.installEvent = {};
    const a = render(<SetupGate />);
    await userEvent.click(await screen.findByRole('button', { name: /Install app/ }));
    expect(h.prompt).toHaveBeenCalled();
    expect(screen.getByRole('link', { name: /Android app file/ })).toHaveAttribute('href', 'https://crm.test/static/7heaven.apk');
    a.unmount();

    h.android = false; h.ios = true; h.installEvent = null; h.push = 'install';
    const b = render(<SetupGate />);
    expect(await screen.findByText(/Add to Home Screen/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Allow notifications' })).not.toBeInTheDocument();
    b.unmount();

    h.ios = false; h.installed = true; h.push = 'off';
    render(<SetupGate />);
    await screen.findByText('Set up 7Heaven on your phone');
    expect(screen.queryByLabelText('Install the app')).not.toBeInTheDocument();
  });
});
