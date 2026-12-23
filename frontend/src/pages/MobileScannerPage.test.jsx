import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const h = vi.hoisted(() => ({ showToast: vi.fn(), navigate: vi.fn() }));
vi.mock('react-router-dom', async (orig) => ({ ...(await orig()), useNavigate: () => h.navigate }));
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: { _id: 's1', firstName: 'Sana', lastName: 'Sales', role: 'Sales' } }) }));
vi.mock('../context/ToastContext', () => ({ useToast: () => ({ showToast: h.showToast }) }));
vi.mock('../services/api', () => ({ getErrorMessage: (e, f) => e?.message || f, default: {} }));
vi.mock('canvas-confetti', () => ({ default: vi.fn() }));
vi.mock('../utils/scanPrep', () => ({ prepareScanImage: vi.fn(async (u) => `prepared:${u}`) }));
vi.mock('../services/scannerService', () => ({ default: { processScan: vi.fn() } }));
vi.mock('../services/guestService', () => ({ default: { createGuest: vi.fn() } }));
vi.mock('../services/supplierService', () => ({ default: { createSupplier: vi.fn() } }));
vi.mock('../services/userService', () => ({ default: { getUsers: vi.fn() } }));

import scannerService from '../services/scannerService';
import guestService from '../services/guestService';
import supplierService from '../services/supplierService';
import userService from '../services/userService';
import MobileScannerPage from './MobileScannerPage';

const card = {
  guestNames: 'Rajesh Kumar Sharma', designation: 'Director - Operations', companyName: 'Himalayan Holidays Pvt. Ltd.',
  email: 'rajesh@himalayanholidays.in', emails: ['rajesh@himalayanholidays.in', 'info@himalayanholidays.in'],
  contactNumber: '+91 98765 43210', phone: '+91 98765 43210',
  phones: [{ number: '+91 98765 43210', kind: 'mobile' }, { number: '+91 98250 11122', kind: 'mobile' }, { number: '0265 2345678', kind: 'landline' }],
  website: 'www.himalayanholidays.in', address: '12, Alkapuri Society, Vadodara 390007, Gujarat', city: 'Vadodara', country: 'India', guessed: [], missing: [], rawText: 'raw text'
};

const show = () => render(<MemoryRouter><MobileScannerPage /></MemoryRouter>);
const upload = async (file = new File(['x'], 'card.png', { type: 'image/png' })) => {
  const input = document.querySelector('input[type="file"]');
  await userEvent.upload(input, file);
};

beforeEach(() => {
  vi.clearAllMocks();
  userService.getUsers.mockResolvedValue({ success: true, data: [{ _id: 'o1', firstName: 'Omar', lastName: 'Ops', role: 'Ops', active: true }, { _id: 's1', firstName: 'Sana', lastName: 'Sales', role: 'Sales', active: true }] });
  scannerService.processScan.mockResolvedValue({ success: true, message: 'ok', data: card });
});
afterEach(cleanup);

describe('the card scanner screen', () => {
  it('shows every phone number and email found, the company, the person and where they are - and sends a cleaned-up and the original image', async () => {
    show();
    await upload();
    expect(await screen.findByText('Rajesh Kumar Sharma')).toBeInTheDocument();
    expect(screen.getByText('Director - Operations')).toBeInTheDocument();
    for (const n of ['+91 98765 43210', '+91 98250 11122', '0265 2345678']) expect(screen.getByRole('radio', { name: new RegExp(n.replace(/[+]/g, '\\+')) })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /rajesh@himalayanholidays\.in/ })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /info@himalayanholidays\.in/ })).toBeInTheDocument();
    expect(screen.getByText('Himalayan Holidays Pvt. Ltd.')).toBeInTheDocument();
    expect(screen.getByText('www.himalayanholidays.in')).toBeInTheDocument();
    expect(screen.getByText('Phone numbers (3)')).toBeInTheDocument();
    const payload = scannerService.processScan.mock.calls[0][0];
    expect(payload.image).toMatch(/^prepared:data:/);
    expect(payload.originalImage).toMatch(/^data:/);
  });

  it('says plainly what was not found, and never pretends: empty fields read "Not found" / "None detected"', async () => {
    scannerService.processScan.mockResolvedValue({ success: true, message: 'Document read, but no email address or phone number could be found.', data: { ...card, guestNames: '', companyName: '', email: '', emails: [], contactNumber: '', phone: '', phones: [], website: '', address: '', city: '', country: '', designation: '', missing: ['name', 'company', 'email', 'phone'] } });
    show();
    await upload();
    expect(await screen.findByRole('status')).toHaveTextContent('Not found on this card: name, company, email address, phone number');
    expect(screen.getAllByText('None detected')).toHaveLength(2);
    expect(screen.getAllByText('Not found').length).toBeGreaterThanOrEqual(2);
    expect(h.showToast).toHaveBeenCalledWith(expect.stringMatching(/could be found/), 'warning');
  });

  it('marks a company that was only guessed from the email address', async () => {
    scannerService.processScan.mockResolvedValue({ success: true, message: '', data: { ...card, companyName: 'Bluehorizon Tours', guessed: ['company'] } });
    show();
    await upload();
    expect(await screen.findByText(/guessed from the email address/)).toBeInTheDocument();
  });

  it('lets the person choose which number and email is the main one, and keeps the others in the notes', async () => {
    guestService.createGuest.mockResolvedValue({ success: true, data: { srNo: 'SR-9' } });
    show();
    await upload();
    await screen.findByText('Rajesh Kumar Sharma');
    await userEvent.click(screen.getByRole('radio', { name: /98250 11122/ }));
    await userEvent.click(screen.getByRole('radio', { name: /info@himalayanholidays\.in/ }));
    await userEvent.click(screen.getByRole('button', { name: /Add to Guest List/ }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByDisplayValue('+91 98250 11122')).toBeInTheDocument();
    expect(within(dialog).getByDisplayValue('info@himalayanholidays.in')).toBeInTheDocument();

    // the fields the server requires - destination, travel date, ops - are on the form, with the first Ops person chosen
    expect(within(dialog).getByLabelText(/Ops/)).toHaveDisplayValue('Omar Ops');
    await userEvent.type(within(dialog).getByLabelText(/Destination/), 'Bhutan');
    await userEvent.type(within(dialog).getByLabelText(/Travel Date/), '2027-03-10');
    await userEvent.click(within(dialog).getByRole('button', { name: /Confirm & Save to Guest List/ }));
    await waitFor(() => expect(guestService.createGuest).toHaveBeenCalled());
    const sent = guestService.createGuest.mock.calls[0][0];
    expect(sent).toMatchObject({ guestNames: 'Rajesh Kumar Sharma', contactNumber: '+91 98250 11122', email: 'info@himalayanholidays.in', destination: 'Bhutan', travelDate: '2027-03-10', ops: 'Omar Ops', opsId: 'o1' });
    expect(sent.notes).toContain('Other numbers: +91 98765 43210, 0265 2345678');
    expect(sent.notes).toContain('Other emails: rajesh@himalayanholidays.in');
    expect(sent.notes).toContain('Himalayan Holidays Pvt. Ltd.');
    expect(h.navigate).toHaveBeenCalledWith('/guests');
  });

  it('prefills a supplier from the company, the person, the chosen number and email, city and country - nothing invented', async () => {
    supplierService.createSupplier.mockResolvedValue({ success: true, data: { supplierName: 'Himalayan Holidays Pvt. Ltd.' } });
    show();
    await upload();
    await screen.findByText('Rajesh Kumar Sharma');
    await userEvent.click(screen.getByRole('button', { name: /Add to Supplier List/ }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByDisplayValue('Himalayan Holidays Pvt. Ltd.')).toBeInTheDocument();
    expect(within(dialog).getByDisplayValue('Rajesh Kumar Sharma')).toBeInTheDocument();
    expect(within(dialog).getByDisplayValue('+91 98765 43210')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: /Confirm & Save to Supplier List/ }));
    await waitFor(() => expect(supplierService.createSupplier).toHaveBeenCalledWith(expect.objectContaining({ supplierName: 'Himalayan Holidays Pvt. Ltd.', email: 'rajesh@himalayanholidays.in', phone: '+91 98765 43210', city: 'Vadodara', country: 'India', category: 'Domestic' })));
  });

  it('types the Ops person by hand when the list of people cannot be read', async () => {
    userService.getUsers.mockResolvedValue({ success: false, message: 'Permission Denied' });
    show();
    await upload();
    await screen.findByText('Rajesh Kumar Sharma');
    await userEvent.click(screen.getByRole('button', { name: /Add to Guest List/ }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText(/Ops/).tagName).toBe('INPUT');
  });

  it('shows the engine\'s message when a scan fails', async () => {
    scannerService.processScan.mockResolvedValue({ success: false, message: 'That file is not a readable picture.' });
    show();
    await upload();
    await waitFor(() => expect(h.showToast).toHaveBeenCalledWith('That file is not a readable picture.', 'error'));
  });
});
