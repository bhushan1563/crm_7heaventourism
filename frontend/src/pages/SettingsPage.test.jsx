import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

const h = vi.hoisted(() => ({ user: { role: 'Admin' } }));
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: h.user }) }));
vi.mock('../context/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock('../services/api', () => ({ getErrorMessage: (e, f) => f, default: {} }));
vi.mock('../services/hrService', () => ({ default: { getAllAppData: vi.fn() } }));

import SettingsPage from './SettingsPage';
const show = () => render(<MemoryRouter><SettingsPage /></MemoryRouter>);
afterEach(cleanup);

describe('the CRM Settings page', () => {
  it('shows an Admin the "Download all app data" card', () => {
    show();
    expect(screen.getByRole('heading', { name: /Settings/ })).toBeInTheDocument();
    expect(screen.getByText('Download all app data')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Download Excel/ })).toBeInTheDocument();
  });
  it('tells anyone else it is for administrators, with no download button', () => {
    h.user = { role: 'Sales' };
    show();
    expect(screen.getByText(/for administrators only/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Download/ })).not.toBeInTheDocument();
    h.user = { role: 'Admin' };
  });
});
