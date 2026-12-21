import React from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

const h = vi.hoisted(() => ({ navigate: vi.fn() }));

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual('react-router-dom');
  return { ...actual, useNavigate: () => h.navigate };
});
vi.mock('../../context/AuthContext', () => ({
  useAuth: () => ({ user: { firstName: 'Asha', lastName: 'Rao', role: 'Admin' }, logout: vi.fn() })
}));
vi.mock('../../context/ThemeContext', () => ({ useTheme: () => ({ isDark: false, toggleTheme: vi.fn() }) }));
vi.mock('./NotificationBell', () => ({ default: () => <div>Notifications</div> }));

import HrNavbar from './HrNavbar';

afterEach(() => {
  cleanup();
  h.navigate.mockReset();
});

const show = (path) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="*" element={<HrNavbar />} />
      </Routes>
    </MemoryRouter>
  );

describe('the back button', () => {
  it('is hidden on the HR dashboard root, since there is nothing to go back to', () => {
    show('/hr');
    expect(screen.queryByLabelText('Go back')).not.toBeInTheDocument();
  });

  it('goes back one step in history from any other HR page', () => {
    show('/hr/attendance');
    fireEvent.click(screen.getByLabelText('Go back'));
    expect(h.navigate).toHaveBeenCalledWith(-1);
  });
});
