import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('../../services/api', () => ({ getErrorMessage: (e, f) => e?.message || f, default: {} }));
vi.mock('../../context/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock('../../services/hrService', () => ({ default: { getLoginActivity: vi.fn(), deleteLoginActivity: vi.fn() } }));

import hrService from '../../services/hrService';
import LoginActivity from './LoginActivity';

const events = [
  { _id: 'e1', type: 'login', at: '2026-12-21T04:30:00Z', lat: 22.3072, lng: 73.1812, accuracy: 18.4, place: 'Alkapuri, Vadodara, Gujarat', user: { firstName: 'Asha', lastName: 'Rao' } },
  { _id: 'e2', type: 'logout', at: '2026-12-21T12:45:00Z', lat: 22.31, lng: 73.19, accuracy: null, place: '', user: { firstName: 'Raj', lastName: 'Shah' } },
  { _id: 'e3', type: 'login', at: '2026-12-20T04:30:00Z', lat: null, lng: null, accuracy: null, place: '', user: null }
];

beforeEach(() => { hrService.getLoginActivity.mockReset(); hrService.deleteLoginActivity.mockReset(); hrService.getLoginActivity.mockResolvedValue({ success: true, data: events }); });
afterEach(cleanup);

describe('sign-in & sign-out locations', () => {
  it('lists who signed in or out, where (name and coordinates), and links the coordinates to a map', async () => {
    render(<LoginActivity />);
    expect(await screen.findByText('Alkapuri, Vadodara, Gujarat')).toBeInTheDocument();
    const row = screen.getByText('Asha Rao').closest('tr');
    expect(within(row).getByText('Signed in')).toBeInTheDocument();
    const link = within(row).getByRole('link');
    expect(link).toHaveTextContent('22.30720, 73.18120');
    expect(link).toHaveTextContent('±18 m');
    expect(link).toHaveAttribute('href', 'https://www.google.com/maps?q=22.3072,73.1812');
    const out = screen.getByText('Raj Shah').closest('tr');
    expect(within(out).getByText('Signed out')).toBeInTheDocument();
    expect(within(out).getByText('Name not available')).toBeInTheDocument();
  });

  it('says plainly when no location was shared, and names a deleted person', async () => {
    render(<LoginActivity />);
    const row = (await screen.findByText('Deleted user')).closest('tr');
    expect(within(row).getByText('No location shared')).toBeInTheDocument();
    expect(within(row).getByText('—')).toBeInTheDocument();
  });

  it('searches by person or place', async () => {
    render(<LoginActivity />);
    await screen.findByText('Asha Rao');
    await userEvent.type(screen.getByLabelText('Search sign-in activity'), 'vadodara');
    expect(screen.getByText('Asha Rao')).toBeInTheDocument();
    expect(screen.queryByText('Raj Shah')).not.toBeInTheDocument();
  });

  it('shows a plain message when loading fails', async () => {
    hrService.getLoginActivity.mockResolvedValue({ success: false, message: 'Permission Denied: nope' });
    render(<LoginActivity />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Permission Denied: nope');
  });

  it('deletes the ticked records after a confirmation, and reloads', async () => {
    hrService.deleteLoginActivity.mockResolvedValue({ success: true, message: '1 record deleted.' });
    render(<LoginActivity />);
    await screen.findByText('Asha Rao');
    expect(screen.getByRole('button', { name: /Delete selected \(0\)/ })).toBeDisabled();
    await userEvent.click(within(screen.getByText('Asha Rao').closest('tr')).getByRole('checkbox'));
    await userEvent.click(screen.getByRole('button', { name: /Delete selected \(1\)/ }));
    expect(hrService.deleteLoginActivity).not.toHaveBeenCalled(); // asks first
    await userEvent.click(screen.getByRole('button', { name: 'Yes, delete' }));
    await waitFor(() => expect(hrService.deleteLoginActivity).toHaveBeenCalledWith({ ids: ['e1'] }));
    await waitFor(() => expect(hrService.getLoginActivity).toHaveBeenCalledTimes(2));
  });

  it('"select all" ticks every row shown', async () => {
    render(<LoginActivity />);
    await screen.findByText('Asha Rao');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select all shown' }));
    expect(screen.getByRole('button', { name: /Delete selected \(3\)/ })).toBeEnabled();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select all shown' }));
    expect(screen.getByRole('button', { name: /Delete selected \(0\)/ })).toBeDisabled();
  });

  it('"Delete all" removes everything in the chosen dates; cancelling deletes nothing', async () => {
    hrService.deleteLoginActivity.mockResolvedValue({ success: true, message: '3 records deleted.' });
    render(<LoginActivity />);
    await screen.findByText('Asha Rao');
    await userEvent.click(screen.getByRole('button', { name: /Delete all \(3\)/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(hrService.deleteLoginActivity).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: /Delete all \(3\)/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Yes, delete' }));
    await waitFor(() => expect(hrService.deleteLoginActivity).toHaveBeenCalledWith({ all: true, from: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), to: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) }));
  });

  it('while a search is narrowing the list, "Delete all" means only the rows shown', async () => {
    hrService.deleteLoginActivity.mockResolvedValue({ success: true, message: '1 record deleted.' });
    render(<LoginActivity />);
    await screen.findByText('Asha Rao');
    await userEvent.type(screen.getByLabelText('Search sign-in activity'), 'vadodara');
    await userEvent.click(screen.getByRole('button', { name: /Delete all \(1\)/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Yes, delete' }));
    await waitFor(() => expect(hrService.deleteLoginActivity).toHaveBeenCalledWith({ ids: ['e1'] }));
  });
});
