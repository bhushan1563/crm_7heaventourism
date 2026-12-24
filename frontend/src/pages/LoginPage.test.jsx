import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const h = vi.hoisted(() => ({ event: null, installed: false, ios: false, android: false, prompt: vi.fn(async () => true) }));
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ login: vi.fn() }) }));
vi.mock('../context/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock('../utils/installPrompt', () => ({
  getInstallEvent: () => h.event,
  onInstallEvent: () => () => {},
  promptInstall: (...a) => h.prompt(...a),
  isInstalledApp: () => h.installed,
  isIos: () => h.ios,
  isAndroid: () => h.android
}));

import LoginPage from './LoginPage';

const show = () => render(<MemoryRouter><LoginPage /></MemoryRouter>);

beforeEach(() => { h.event = null; h.installed = false; h.ios = false; h.android = false; h.prompt.mockClear(); });
afterEach(cleanup);

describe('the sign-in page and the app', () => {
  it('never offers a file to download: no link, no "Download Mobile App", nothing pointing at an APK', () => {
    show();
    expect(screen.queryByText(/Download Mobile App/i)).not.toBeInTheDocument();
    expect(document.querySelector('a[href*=".apk"]')).toBeNull();
    expect(document.body.innerHTML).not.toMatch(/\.apk/i);
  });

  it('"Install the 7Heaven app" opens the browser\'s own install dialog when it is available', async () => {
    h.event = {};
    show();
    await userEvent.click(screen.getByRole('button', { name: 'Install the 7Heaven app' }));
    expect(h.prompt).toHaveBeenCalledTimes(1);
  });

  it('otherwise it explains the browser menu for this phone', async () => {
    h.android = true;
    show();
    await userEvent.click(screen.getByRole('button', { name: 'Install the 7Heaven app' }));
    expect(h.prompt).not.toHaveBeenCalled();
    expect(screen.getByRole('note')).toHaveTextContent('Install app');
    cleanup();
    h.android = false; h.ios = true;
    show();
    await userEvent.click(screen.getByRole('button', { name: 'Install the 7Heaven app' }));
    expect(screen.getByRole('note')).toHaveTextContent('Add to Home Screen');
  });

  it('is not shown at all inside the installed app', () => {
    h.installed = true;
    show();
    expect(screen.queryByRole('button', { name: /Install the 7Heaven app/ })).not.toBeInTheDocument();
  });
});
