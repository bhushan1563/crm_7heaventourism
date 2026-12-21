import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const h = vi.hoisted(() => ({ user: { _id: 'u1', firstName: 'Asha', lastName: 'Rao', role: 'Sales' }, showToast: vi.fn() }));
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: h.user }) }));
vi.mock('../../context/ToastContext', () => ({ useToast: () => ({ showToast: h.showToast }) }));
vi.mock('../../services/api', () => ({ getErrorMessage: (e, fallback) => e?.message || fallback, default: {} }));
vi.mock('../../services/hrService', () => ({
  default: { getMyTasks: vi.fn(), listAllTasks: vi.fn(), createTask: vi.fn(), updateTask: vi.fn(), updateTaskStatus: vi.fn(), deleteTask: vi.fn(), listEmployees: vi.fn() }
}));

import hrService from '../../services/hrService';
import DailyTasksPage from './DailyTasksPage';

const show = () => render(<MemoryRouter><DailyTasksPage /></MemoryRouter>);

const task = { _id: 't1', title: 'Call the vendor', description: '', dueDate: '2026-12-25', priority: 'high', status: 'pending', assignedByName: 'Admin User' };

beforeEach(() => {
  for (const fn of Object.values(hrService)) fn.mockReset();
  h.showToast.mockReset();
});
afterEach(cleanup);

describe('an employee', () => {
  it('sees their own tasks and can change status', async () => {
    h.user = { _id: 'u1', firstName: 'Asha', lastName: 'Rao', role: 'Sales' };
    hrService.getMyTasks.mockResolvedValue({ success: true, data: [task] });
    hrService.updateTaskStatus.mockResolvedValue({ success: true, data: { ...task, status: 'done' } });
    show();
    expect(await screen.findByText('Call the vendor')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Status for Call the vendor'), 'done');
    // Nothing is saved until the person presses Save - the comment box opens first.
    expect(hrService.updateTaskStatus).not.toHaveBeenCalled();
    await userEvent.type(screen.getByLabelText(/Comment/), 'Vendor confirmed by phone');
    await userEvent.click(screen.getByRole('button', { name: 'Save status' }));
    await waitFor(() => expect(hrService.updateTaskStatus).toHaveBeenCalledWith('t1', 'done', 'Vendor confirmed by phone'));
  });

  it('can save a status change without any comment', async () => {
    h.user = { _id: 'u1', firstName: 'Asha', lastName: 'Rao', role: 'Sales' };
    hrService.getMyTasks.mockResolvedValue({ success: true, data: [task] });
    hrService.updateTaskStatus.mockResolvedValue({ success: true, data: { ...task, status: 'in_progress' } });
    show();
    await screen.findByText('Call the vendor');
    await userEvent.selectOptions(screen.getByLabelText('Status for Call the vendor'), 'in_progress');
    await userEvent.click(screen.getByRole('button', { name: 'Save status' }));
    await waitFor(() => expect(hrService.updateTaskStatus).toHaveBeenCalledWith('t1', 'in_progress', ''));
  });

  it('can add only a comment, and sees the history of comments', async () => {
    h.user = { _id: 'u1', firstName: 'Asha', lastName: 'Rao', role: 'Sales' };
    const withHistory = { ...task, history: [{ at: '2026-12-20T10:00:00Z', byName: 'Admin User', fromStatus: 'pending', toStatus: 'pending', comment: 'Please hurry' }] };
    hrService.getMyTasks.mockResolvedValue({ success: true, data: [withHistory] });
    hrService.updateTaskStatus.mockResolvedValue({ success: true, message: 'Comment added.', data: { ...withHistory, history: [...withHistory.history, { at: '2026-12-21T10:00:00Z', byName: 'Asha Rao', fromStatus: 'pending', toStatus: 'pending', comment: 'On it' }] } });
    show();
    await screen.findByText('Call the vendor');
    await userEvent.click(screen.getByRole('button', { name: /Comments \(1\)/ }));
    expect(screen.getByText('Please hurry')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Add comment' }));
    // With no status change, saving is disabled until something is written.
    const [, save] = screen.getAllByRole('button', { name: 'Add comment' });
    expect(save).toBeDisabled();
    await userEvent.type(screen.getByLabelText(/Comment/), 'On it');
    expect(save).toBeEnabled();
    await userEvent.click(save);
    await waitFor(() => expect(hrService.updateTaskStatus).toHaveBeenCalledWith('t1', 'pending', 'On it'));
    expect(await screen.findByText('On it')).toBeInTheDocument();
  });

  it('has no assign form or admin board', async () => {
    h.user = { _id: 'u1', firstName: 'Asha', lastName: 'Rao', role: 'Sales' };
    hrService.getMyTasks.mockResolvedValue({ success: true, data: [] });
    show();
    await screen.findByText('Nothing assigned to you right now.');
    expect(screen.queryByText('Assign a task')).not.toBeInTheDocument();
  });
});

describe('an Admin', () => {
  beforeEach(() => {
    h.user = { _id: 'admin1', firstName: 'Admin', lastName: 'User', role: 'Admin' };
    hrService.listEmployees.mockResolvedValue({ success: true, data: [{ _id: 'u1', firstName: 'Asha', lastName: 'Rao' }] });
  });

  it('assigns a task and sees it on the board', async () => {
    hrService.listAllTasks.mockResolvedValue({ success: true, data: [task] });
    hrService.createTask.mockResolvedValue({ success: true, data: task });
    show();
    await userEvent.selectOptions(await screen.findByLabelText('Assign to'), 'u1');
    await userEvent.type(screen.getByLabelText('Title'), 'Call the vendor');
    await userEvent.click(screen.getByRole('button', { name: /assign task/i }));
    await waitFor(() => expect(hrService.createTask).toHaveBeenCalledWith(expect.objectContaining({ assignedTo: 'u1', title: 'Call the vendor' })));
    expect(await screen.findByText('Every assigned task')).toBeInTheDocument();
  });

  it('removes a task from the board', async () => {
    hrService.listAllTasks.mockResolvedValue({ success: true, data: [{ ...task, assignedTo: { firstName: 'Asha', lastName: 'Rao' } }] });
    hrService.deleteTask.mockResolvedValue({ success: true, message: 'Task removed.' });
    show();
    await screen.findByText('Call the vendor');
    await userEvent.click(screen.getAllByRole('button').find((b) => b.querySelector('svg.lucide-trash2')));
    await waitFor(() => expect(hrService.deleteTask).toHaveBeenCalledWith('t1'));
  });
});
