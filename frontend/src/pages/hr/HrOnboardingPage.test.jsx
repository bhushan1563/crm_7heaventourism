import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const h = vi.hoisted(() => ({ user: { _id: 'u1', firstName: 'Asha', lastName: 'Rao', role: 'Sales', email: 'asha@example.com' }, showToast: vi.fn() }));
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: h.user }) }));
vi.mock('../../context/ToastContext', () => ({ useToast: () => ({ showToast: h.showToast }) }));
vi.mock('../../services/api', () => ({ getErrorMessage: (e, fallback) => e?.message || fallback, default: {} }));
vi.mock('../../services/hrService', () => ({
  default: {
    getMyOnboarding: vi.fn(), submitOnboarding: vi.fn(), listPendingOnboarding: vi.fn(), decideOnboarding: vi.fn(), listDepartments: vi.fn(),
    getMyAttendance: vi.fn(), getMyLeave: vi.fn(), getTodayAttendance: vi.fn(), checkIn: vi.fn(), checkOut: vi.fn(),
    listEmployees: vi.fn(), getAttendanceReport: vi.fn(), listAllTasks: vi.fn(), listThreads: vi.fn(), getLeaveForApproval: vi.fn(), listAnnouncements: vi.fn(),
    getTeamHrReport: vi.fn()
  }
}));
vi.mock('../../services/mediaService', () => ({ uploadPhoto: vi.fn(), mediaUrl: (token) => `https://cdn.test/${token}` }));

import hrService from '../../services/hrService';
import { uploadPhoto } from '../../services/mediaService';
import HrOnboardingPage from './HrOnboardingPage';

const show = () => render(<MemoryRouter><HrOnboardingPage /></MemoryRouter>);

const onboarding = (over = {}) => ({ hrStatus: 'not_started', employeeId: '', department: null, hrProfile: {}, ...over });

beforeEach(() => {
  for (const fn of Object.values(hrService)) fn.mockReset();
  hrService.getTeamHrReport.mockResolvedValue({ success: true, data: { dailyTrend: [] } });
  hrService.getTodayAttendance.mockResolvedValue({ success: true, data: null });
  uploadPhoto.mockReset();
  h.showToast.mockReset();
  h.user = { _id: 'u1', firstName: 'Asha', lastName: 'Rao', role: 'Sales', email: 'asha@example.com' };
});
afterEach(cleanup);

describe('a new employee', () => {
  it('sees the onboarding form when nothing has been submitted yet', async () => {
    hrService.getMyOnboarding.mockResolvedValue({ success: true, data: onboarding() });
    show();
    expect(await screen.findByText(/Complete your HR onboarding/)).toBeInTheDocument();
    expect(screen.getByLabelText('Aadhar Number')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /submit for verification/i })).toBeInTheDocument();
  });

  it('uploads a document and submits the full form', async () => {
    hrService.getMyOnboarding.mockResolvedValue({ success: true, data: onboarding() });
    uploadPhoto.mockResolvedValue({ token: 'tok-aadhar', width: 100, height: 100 });
    hrService.submitOnboarding.mockResolvedValue({ success: true, message: 'Submitted.', data: onboarding({ hrStatus: 'pending_verification' }) });
    show();
    await screen.findByText(/Complete your HR onboarding/);

    await userEvent.type(screen.getByLabelText('Aadhar Number'), '2345 6789 0124');
    await userEvent.type(screen.getByLabelText('PAN Number'), 'ABCDE1234F');
    await userEvent.type(screen.getByLabelText('Personal Email'), 'me@example.com');
    await userEvent.type(screen.getByLabelText('Mobile Number'), '9876543210');
    await userEvent.type(screen.getByLabelText("Parent's Mobile Number"), '9876500000');
    await userEvent.selectOptions(screen.getByLabelText('Blood Group'), 'O+');
    await userEvent.type(screen.getByLabelText('Current Address'), '123 Main Street');

    const file = new File(['x'], 'aadhar.jpg', { type: 'image/jpeg' });
    const aadharTile = screen.getByText('Aadhar Card').closest('.hr-doc-upload');
    const aadharInput = aadharTile.querySelector('input[type="file"]');
    await userEvent.upload(aadharInput, file);
    await waitFor(() => expect(uploadPhoto).toHaveBeenCalledWith(file, 'hr_onboarding'));
    await within(aadharTile).findByText('Replace photo');

    // the person's own photo is required too, and on a phone it opens the front camera
    const photoTile = screen.getByText('Your photo', { selector: 'strong' }).closest('.hr-doc-upload');
    const photoInput = photoTile.querySelector('input[type="file"]');
    expect(photoInput).toHaveAttribute('capture', 'user');
    expect(aadharInput).not.toHaveAttribute('capture');

    await userEvent.click(screen.getByRole('button', { name: /submit for verification/i }));
    expect(await screen.findByText('Please add your photo.')).toBeInTheDocument(); // not sent without it
    expect(hrService.submitOnboarding).not.toHaveBeenCalled();

    uploadPhoto.mockResolvedValueOnce({ token: 'tok-face', width: 100, height: 100 });
    const selfie = new File(['y'], 'me.jpg', { type: 'image/jpeg' });
    await userEvent.upload(photoInput, selfie);
    await within(photoTile).findByText('Retake / replace photo');

    await userEvent.click(screen.getByRole('button', { name: /submit for verification/i }));
    await waitFor(() => expect(hrService.submitOnboarding).toHaveBeenCalled());
    expect(hrService.submitOnboarding.mock.calls[0][0]).toMatchObject({ aadharNumber: '234567890124', aadharDocToken: 'tok-aadhar', photoToken: 'tok-face' });
    expect(await screen.findByText(/Your details have been submitted/)).toBeInTheDocument();
  });

  it('only lets digits into the Aadhar Number field, capped at 12', async () => {
    hrService.getMyOnboarding.mockResolvedValue({ success: true, data: onboarding() });
    show();
    await screen.findByText(/Complete your HR onboarding/);
    const input = screen.getByLabelText('Aadhar Number');
    await userEvent.type(input, 'ab23 45-67 89012345');
    expect(input).toHaveValue('234567890123');
  });

  it('rejects an invalid Aadhar/PAN/mobile format without ever hitting the server', async () => {
    hrService.getMyOnboarding.mockResolvedValue({ success: true, data: onboarding() });
    show();
    await screen.findByText(/Complete your HR onboarding/);

    await userEvent.type(screen.getByLabelText('Aadhar Number'), '111122223333');
    await userEvent.type(screen.getByLabelText('PAN Number'), 'ABCDE1234F');
    await userEvent.type(screen.getByLabelText('Personal Email'), 'me@example.com');
    await userEvent.type(screen.getByLabelText('Mobile Number'), '9876543210');
    await userEvent.type(screen.getByLabelText("Parent's Mobile Number"), '9876500000');
    await userEvent.selectOptions(screen.getByLabelText('Blood Group'), 'O+');
    await userEvent.type(screen.getByLabelText('Current Address'), '123 Main Street');

    await userEvent.click(screen.getByRole('button', { name: /submit for verification/i }));
    expect(await screen.findByText(/cannot start with 0 or 1/)).toBeInTheDocument();
    expect(hrService.submitOnboarding).not.toHaveBeenCalled();
  });
});

describe('status states', () => {
  it('shows a pending banner while verification is in progress', async () => {
    hrService.getMyOnboarding.mockResolvedValue({ success: true, data: onboarding({ hrStatus: 'pending_verification' }) });
    show();
    expect(await screen.findByText(/Your details have been submitted/)).toBeInTheDocument();
  });

  it('shows the dashboard with the employee ID once verified', async () => {
    hrService.getMyOnboarding.mockResolvedValue({ success: true, data: onboarding({ hrStatus: 'verified', employeeId: 'EMP-ABC123' }) });
    hrService.getMyAttendance.mockResolvedValue({ success: true, data: [] });
    hrService.getMyLeave.mockResolvedValue({ success: true, data: [] });
    show();
    expect(await screen.findByText(/Welcome back/)).toBeInTheDocument();
    expect(screen.getByText('EMP-ABC123')).toBeInTheDocument();
  });

  it('shows the rejection reason and lets the form be resubmitted', async () => {
    hrService.getMyOnboarding.mockResolvedValue({
      success: true,
      data: onboarding({ hrStatus: 'rejected', hrProfile: { rejectionReason: 'PAN photo is blurry.', aadharNumber: '1234' } })
    });
    show();
    expect(await screen.findByText(/PAN photo is blurry\./)).toBeInTheDocument();
    expect(screen.getByLabelText('Aadhar Number')).toHaveValue('1234');
  });
});

describe('an Admin', () => {
  beforeEach(() => {
    h.user = { _id: 'admin1', firstName: 'Admin', lastName: 'User', role: 'Admin', email: 'admin@example.com' };
  });

  it('sees the team dashboard, not the onboarding form', async () => {
    hrService.listEmployees.mockResolvedValue({ success: true, data: [] });
    hrService.getAttendanceReport.mockResolvedValue({ success: true, data: [] });
    hrService.listAllTasks.mockResolvedValue({ success: true, data: [] });
    hrService.listThreads.mockResolvedValue({ success: true, data: [] });
    hrService.getLeaveForApproval.mockResolvedValue({ success: true, data: [] });
    hrService.listAnnouncements.mockResolvedValue({ success: true, data: [] });
    hrService.listPendingOnboarding.mockResolvedValue({ success: true, data: [] });
    show();
    expect(await screen.findByText('Total Employees')).toBeInTheDocument();
    expect(screen.queryByText(/Complete your HR onboarding/)).not.toBeInTheDocument();
  });
});
