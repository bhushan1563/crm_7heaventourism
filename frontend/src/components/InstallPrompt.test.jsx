import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const h = vi.hoisted(() => ({ mobile: true, installed: false, ios: false, android: true, event: null, prompt: vi.fn(async () => true) }));
vi.mock('../services/api', () => ({ API_ORIGIN: 'https://crm.test' }));
vi.mock('../assets/logo.webp', () => ({ default: 'logo.webp' }));
vi.mock('../utils/installPrompt', () => ({
  getInstallEvent: () => h.event, onInstallEvent: () => () => {}, promptInstall: (...a) => h.prompt(...a),
  isIos: () => h.ios, isAndroid: () => h.android, isInstalledApp: () => h.installed, isMobileDevice: () => h.mobile
}));

import InstallPrompt from './InstallPrompt';

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  Object.assign(h, { mobile: true, installed: false, ios: false, android: true, event: {} });
  h.prompt.mockClear();
  sessionStorage.clear();
  document.documentElement.className = '';
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

const wait = (ms) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

describe('the "install the app" sheet', () => {
  it('appears 3 seconds after the app opens in a phone browser, not before', async () => {
    render(<InstallPrompt />);
    await wait(2500);
    expect(screen.queryByRole('dialog', { name: 'Install the app' })).not.toBeInTheDocument();
    await wait(700);
    expect(screen.getByRole('dialog', { name: 'Install the app' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Install the app/ })).toBeInTheDocument();
  });

  it('shows exactly twice per visit: at 3 seconds, and 10 seconds after "Not now" - then never again', async () => {
    render(<InstallPrompt />);
    await wait(3100);
    await userEvent.click(screen.getAllByRole('button', { name: 'Not now' })[0]);
    expect(screen.queryByRole('dialog', { name: 'Install the app' })).not.toBeInTheDocument();
    await wait(9000);
    expect(screen.queryByRole('dialog', { name: 'Install the app' })).not.toBeInTheDocument();
    await wait(1500);
    expect(screen.getByRole('dialog', { name: 'Install the app' })).toBeInTheDocument(); // the second time
    await userEvent.click(screen.getAllByRole('button', { name: 'Not now' })[0]);
    await wait(60000);
    expect(screen.queryByRole('dialog', { name: 'Install the app' })).not.toBeInTheDocument(); // that was the last
  });

  it('does not come back after two showings even when the app is opened again in the same visit', async () => {
    sessionStorage.setItem('install-sheet-shown', '2');
    render(<InstallPrompt />);
    await wait(20000);
    expect(screen.queryByRole('dialog', { name: 'Install the app' })).not.toBeInTheDocument();
  });

  it('is for phones in the browser only: never on a laptop or in the installed app', async () => {
    h.mobile = false;
    const a = render(<InstallPrompt />); await wait(5000);
    expect(a.container).toBeEmptyDOMElement(); a.unmount();
    h.mobile = true; h.installed = true;
    const b = render(<InstallPrompt />); await wait(5000);
    expect(b.container).toBeEmptyDOMElement();
  });

  it('waits (without using up a showing) while the setup screen or a full-screen chat is on', async () => {
    document.documentElement.classList.add('hr-chat-fullscreen');
    render(<InstallPrompt />);
    await wait(7000);
    expect(screen.queryByRole('dialog', { name: 'Install the app' })).not.toBeInTheDocument();
    expect(sessionStorage.getItem('install-sheet-shown')).toBeNull();
    document.documentElement.classList.remove('hr-chat-fullscreen');
    await wait(3500);
    expect(screen.getByRole('dialog', { name: 'Install the app' })).toBeInTheDocument();
  });

  it('Install asks the browser; without an install event on Android it explains the browser menu (never an app file to download); on iPhone the Home Screen steps', async () => {
    const a = render(<InstallPrompt />); await wait(3100);
    await userEvent.click(screen.getByRole('button', { name: /Install the app/ }));
    expect(h.prompt).toHaveBeenCalled();
    a.unmount(); sessionStorage.clear();

    h.event = null;
    const b = render(<InstallPrompt />); await wait(3100);
    expect(screen.getByText(/choose/)).toHaveTextContent('Install app');
    expect(screen.queryByRole('link')).not.toBeInTheDocument(); // no app file to download: the app is the website, installed
    b.unmount(); sessionStorage.clear();

    h.android = false; h.ios = true;
    render(<InstallPrompt />); await wait(3100);
    expect(screen.getByText(/Add to Home Screen/)).toBeInTheDocument();
  });
});
