import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const h = vi.hoisted(() => ({ user: { role: 'Admin' }, showToast: vi.fn(), saveAllData: vi.fn() }));
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: h.user }) }));
vi.mock('../../context/ToastContext', () => ({ useToast: () => ({ showToast: h.showToast }) }));
vi.mock('../../services/api', () => ({ getErrorMessage: (e, fallback) => e?.message || fallback, default: {} }));
vi.mock('../../services/hrService', () => ({ default: { getAllAppData: vi.fn() } }));
vi.mock('../../utils/fullExport', () => ({ saveAllData: (...a) => h.saveAllData(...a) }));

import hrService from '../../services/hrService';
import DataExportPanel from './DataExportPanel';

const data = { success: true, collections: [{ name: 'users', columns: ['_id'], rows: [{ _id: '1' }], count: 1 }, { name: 'guests', columns: [], rows: [], count: 0 }] };

beforeEach(() => { hrService.getAllAppData.mockReset(); h.saveAllData.mockReset(); h.showToast.mockReset(); h.user = { role: 'Admin' }; });
afterEach(cleanup);

describe('Download all app data', () => {
  it('is not shown to anyone but an Admin', () => {
    h.user = { role: 'Sales' };
    const { container } = render(<DataExportPanel />);
    expect(container).toBeEmptyDOMElement();
  });

  it('asks first, and nothing is fetched or saved if the Admin says no', async () => {
    render(<DataExportPanel />);
    await userEvent.click(screen.getByRole('button', { name: /Download Excel/ }));
    expect(await screen.findByText(/private details/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(hrService.getAllAppData).not.toHaveBeenCalled();
    expect(h.saveAllData).not.toHaveBeenCalled();
  });

  it('saves an Excel file after the Admin confirms', async () => {
    hrService.getAllAppData.mockResolvedValue(data);
    render(<DataExportPanel />);
    await userEvent.click(screen.getByRole('button', { name: /Download Excel/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Yes, download' }));
    await waitFor(() => expect(h.saveAllData).toHaveBeenCalledWith(data, 'xlsx'));
    expect(h.showToast).toHaveBeenCalledWith('Downloaded 2 tables (1 rows).', 'success');
  });

  it('saves the single CSV when that button is used', async () => {
    hrService.getAllAppData.mockResolvedValue(data);
    render(<DataExportPanel />);
    await userEvent.click(screen.getByRole('button', { name: /Download single CSV/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Yes, download' }));
    await waitFor(() => expect(h.saveAllData).toHaveBeenCalledWith(data, 'csv'));
  });

  it('shows the server\'s reason when it refuses, and saves nothing', async () => {
    hrService.getAllAppData.mockResolvedValue({ success: false, message: 'Only an Admin can download all of the app\'s data.' });
    render(<DataExportPanel />);
    await userEvent.click(screen.getByRole('button', { name: /Download Excel/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Yes, download' }));
    await waitFor(() => expect(h.showToast).toHaveBeenCalledWith(expect.stringMatching(/Only an Admin/), 'error'));
    expect(h.saveAllData).not.toHaveBeenCalled();
  });
});
