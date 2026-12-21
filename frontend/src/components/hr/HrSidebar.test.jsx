import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

const h = vi.hoisted(() => ({ user: { _id: 'u1', firstName: 'Asha', lastName: 'Rao', role: 'Sales' } }));
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: h.user }) }));

import HrSidebar from './HrSidebar';

const show = () => render(<MemoryRouter><HrSidebar /></MemoryRouter>);

afterEach(cleanup);

describe('a Sales account', () => {
  it('never sees Employee Management or Settings, since both reject anyone but an Admin', () => {
    h.user = { _id: 'u1', firstName: 'Asha', lastName: 'Rao', role: 'Sales' };
    show();
    expect(screen.queryByText('Employee Management')).not.toBeInTheDocument();
    expect(screen.queryByText('Settings')).not.toBeInTheDocument();
    expect(screen.getByText('Attendance')).toBeInTheDocument();
    expect(screen.getByText('Payroll & Salary')).toBeInTheDocument();
  });
});

describe('an Admin', () => {
  it('sees every module, including Employee Management, Settings and Chat Audit', () => {
    h.user = { _id: 'admin1', firstName: 'Admin', lastName: 'User', role: 'Admin' };
    show();
    expect(screen.getByText('Employee Management')).toBeInTheDocument();
    expect(screen.getByText('Settings')).toBeInTheDocument();
    expect(screen.getByText('Chat Audit')).toBeInTheDocument();
  });
});
