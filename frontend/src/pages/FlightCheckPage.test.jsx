import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const h = vi.hoisted(() => ({ showToast: vi.fn(), perms: { canRead: true, canCreate: true } }));
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ can: (m, a) => (a === 'canCreate' ? h.perms.canCreate : h.perms.canRead) }) }));
vi.mock('../context/ToastContext', () => ({ useToast: () => ({ showToast: h.showToast }) }));
vi.mock('../services/api', () => ({ getErrorMessage: (e, fallback) => e?.message || fallback, default: {} }));
vi.mock('../services/flightCheckService', () => ({
  default: { search: vi.fn(), compare: vi.fn(), calendar: vi.fn(), listAlerts: vi.fn(), createAlert: vi.fn(), removeAlert: vi.fn() }
}));

import flightCheckService from '../services/flightCheckService';
import FlightCheckPage from './FlightCheckPage';

const show = () => render(<MemoryRouter><FlightCheckPage /></MemoryRouter>);

/** Today + `n` days as YYYY-MM-DD, in local time - so these fixtures never drift into the past as the calendar moves on. */
const addDays = (n) => {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
};
const DEP = addDays(5); // a safely-future departure date
const RET = addDays(10); // a safely-future return date, after DEP
const BEFORE_DEP = addDays(2); // future, but earlier than DEP
const TOO_FAR = addDays(400); // beyond the 330-day search window
const CAL_START = addDays(5);
const CAL_END = addDays(45); // more than 31 days after CAL_START

/** Types a city/airport search into a labelled Flight Check airport box and picks the option for `code`. */
const pickAirport = async (label, query, code) => {
  const input = screen.getByLabelText(label);
  await userEvent.clear(input);
  await userEvent.type(input, query);
  const option = await screen.findByRole('option', { name: new RegExp(`^${code}\\b`) });
  await userEvent.click(option);
};

const itinerary = (over = {}) => ({
  price: 5200, currency: 'INR', airlines: ['IndiGo'], stops: 0, total_duration_min: 135, section: 'top',
  segments: [{ from: { code: 'DEL', name: 'Delhi' }, to: { code: 'BOM', name: 'Mumbai' }, departure: '2026-12-20T08:00:00', arrival: '2026-12-20T10:15:00', arrival_next_day: false, duration_min: 135, aircraft: 'A320' }],
  co2_grams: 90000, co2_typical_grams: 95000, fetched_at: '2026-12-10T10:00:00Z', verify_url: 'https://www.google.com/travel/flights?x=1', badges: ['cheapest', 'nonstop'],
  ...over
});

const searchResponse = (over = {}) => ({
  itineraries: [itinerary()], count: 1, cheapest: itinerary(), fastest: itinerary(), cheapest_nonstop: itinerary(), nonstop_vs_connecting: null,
  cached: false, cache_age_seconds: null, fetched_at: '2026-12-10T10:00:00Z', verify_url: 'https://www.google.com/travel/flights?x=1', ...over
});

beforeEach(() => {
  for (const fn of Object.values(flightCheckService)) fn.mockReset();
  h.showToast.mockReset();
  h.perms.canRead = true;
  h.perms.canCreate = true;
  flightCheckService.listAlerts.mockResolvedValue({ success: true, data: { alerts: [] } });
});
afterEach(cleanup);

describe('access', () => {
  it('is locked end to end for someone without read access', () => {
    h.perms.canRead = false;
    show();
    expect(screen.getByText(/do not have permission to use Flight Check/)).toBeInTheDocument();
  });

  it('lets a read-only user see alerts but not search', async () => {
    h.perms.canCreate = false;
    show();
    expect(screen.getByText(/searching requires permission from an administrator/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /search flights/i })).toBeDisabled();
  });
});

describe('the airport boxes', () => {
  it('finds an airport by city name, not just its code', async () => {
    show();
    await userEvent.type(screen.getByLabelText('From'), 'Delhi');
    expect(await screen.findByRole('option', { name: /^DEL\b/ })).toBeInTheDocument();
  });

  it('will not submit a search until real airports are picked', async () => {
    show();
    await userEvent.type(screen.getByLabelText('From'), 'zzznotaplace');
    await userEvent.click(screen.getByRole('button', { name: /search flights/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/pick a from and to airport/i);
    expect(flightCheckService.search).not.toHaveBeenCalled();
  });
});

describe('search', () => {
  it('runs a search and shows the results with a verify link', async () => {
    flightCheckService.search.mockResolvedValue({ success: true, data: searchResponse() });
    show();
    await pickAirport('From', 'Delhi', 'DEL');
    await pickAirport('To', 'Mumbai', 'BOM');
    fireEvent.change(screen.getByLabelText('Departure date'), { target: { value: DEP } });
    await userEvent.click(screen.getByRole('button', { name: /search flights/i }));

    await waitFor(() => expect(screen.getByText(/1 flight found/)).toBeInTheDocument());
    expect(flightCheckService.search).toHaveBeenCalledWith(expect.objectContaining({
      trip: 'one-way', legs: [{ date: DEP, from_airport: 'DEL', to_airport: 'BOM' }]
    }));
    expect(screen.getByText('INR 5,200')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /details/i }));
    expect(screen.getByRole('link', { name: /verify current price/i })).toHaveAttribute('href', 'https://www.google.com/travel/flights?x=1');
  });

  it('shows the message the service answers with on failure', async () => {
    flightCheckService.search.mockResolvedValue({ success: false, message: 'Flight Check is not configured yet.' });
    show();
    await pickAirport('From', 'DEL', 'DEL');
    await pickAirport('To', 'BOM', 'BOM');
    fireEvent.change(screen.getByLabelText('Departure date'), { target: { value: DEP } });
    await userEvent.click(screen.getByRole('button', { name: /search flights/i }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Flight Check is not configured yet.'));
  });

  it('sends two legs for a round trip', async () => {
    flightCheckService.search.mockResolvedValue({ success: true, data: searchResponse() });
    show();
    await pickAirport('From', 'DEL', 'DEL');
    await pickAirport('To', 'BOM', 'BOM');
    await userEvent.selectOptions(screen.getByLabelText('Trip'), 'round-trip');
    fireEvent.change(screen.getByLabelText('Departure date'), { target: { value: DEP } });
    fireEvent.change(screen.getByLabelText('Return date'), { target: { value: RET } });
    await userEvent.click(screen.getByRole('button', { name: /search flights/i }));
    await waitFor(() => expect(flightCheckService.search).toHaveBeenCalled());
    expect(flightCheckService.search.mock.calls[0][0].legs).toEqual([
      { date: DEP, from_airport: 'DEL', to_airport: 'BOM' },
      { date: RET, from_airport: 'BOM', to_airport: 'DEL' }
    ]);
  });
});

describe('date validation', () => {
  it('rejects a return date before the departure date', async () => {
    show();
    await pickAirport('From', 'DEL', 'DEL');
    await pickAirport('To', 'BOM', 'BOM');
    await userEvent.selectOptions(screen.getByLabelText('Trip'), 'round-trip');
    fireEvent.change(screen.getByLabelText('Departure date'), { target: { value: DEP } });
    fireEvent.change(screen.getByLabelText('Return date'), { target: { value: BEFORE_DEP } });
    await userEvent.click(screen.getByRole('button', { name: /search flights/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/return date must not be before the departure date/i);
    expect(flightCheckService.search).not.toHaveBeenCalled();
  });

  it('rejects a departure date more than 330 days out', async () => {
    show();
    await pickAirport('From', 'DEL', 'DEL');
    await pickAirport('To', 'BOM', 'BOM');
    fireEvent.change(screen.getByLabelText('Departure date'), { target: { value: TOO_FAR } });
    await userEvent.click(screen.getByRole('button', { name: /search flights/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/more than 330 days ahead/i);
    expect(flightCheckService.search).not.toHaveBeenCalled();
  });

  it('rejects a calendar scan longer than 31 days', async () => {
    show();
    await userEvent.click(screen.getByRole('tab', { name: 'Flexible dates' }));
    await pickAirport('From', 'DEL', 'DEL');
    await pickAirport('To', 'BOM', 'BOM');
    fireEvent.change(screen.getByLabelText('From date'), { target: { value: CAL_START } });
    fireEvent.change(screen.getByLabelText('To date (max 31 days)'), { target: { value: CAL_END } });
    await userEvent.click(screen.getByRole('button', { name: /scan dates/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/covers at most 31 days/i);
    expect(flightCheckService.calendar).not.toHaveBeenCalled();
  });
});

describe('compare places', () => {
  it('adds several origins and destinations as chips and compares them', async () => {
    flightCheckService.compare.mockResolvedValue({ success: true, data: { pairs: [], ranked_by_cheapest: [], fetched_at: '2026-12-10T10:00:00Z' } });
    show();
    await userEvent.click(screen.getByRole('tab', { name: 'Compare places' }));
    await pickAirport('From (one or more)', 'DEL', 'DEL');
    await pickAirport('From (one or more)', 'BOM', 'BOM');
    await pickAirport('To (one or more)', 'DXB', 'DXB');
    fireEvent.change(screen.getByLabelText('Departure date'), { target: { value: DEP } });
    await userEvent.click(screen.getByRole('button', { name: /^compare$/i }));

    await waitFor(() => expect(flightCheckService.compare).toHaveBeenCalledWith(expect.objectContaining({ origins: ['DEL', 'BOM'], destinations: ['DXB'] })));
  });
});

describe('price alerts', () => {
  it('loads the signed-in user\'s alerts when the tab is opened', async () => {
    flightCheckService.listAlerts.mockResolvedValue({ success: true, data: { alerts: [{ id: 'a1', from_airport: 'DEL', to_airport: 'BOM', depart_date: DEP, currency: 'INR', target_price: 4000, last_price: null }] } });
    show();
    await userEvent.click(screen.getByRole('tab', { name: 'Price alerts' }));
    await waitFor(() => expect(screen.getByText(/DEL → BOM/)).toBeInTheDocument());
  });

  it('creates an alert and then removes it', async () => {
    flightCheckService.createAlert.mockResolvedValue({ success: true, data: { id: 'a1' } });
    flightCheckService.listAlerts
      .mockResolvedValueOnce({ success: true, data: { alerts: [] } })
      .mockResolvedValueOnce({ success: true, data: { alerts: [{ id: 'a1', from_airport: 'DEL', to_airport: 'BOM', depart_date: DEP, currency: 'INR', target_price: 4000 }] } });
    flightCheckService.removeAlert.mockResolvedValue({ success: true });

    show();
    await userEvent.click(screen.getByRole('tab', { name: 'Price alerts' }));
    await waitFor(() => expect(screen.getByText('No price alerts yet.')).toBeInTheDocument());

    await pickAirport('From', 'DEL', 'DEL');
    await pickAirport('To', 'BOM', 'BOM');
    fireEvent.change(screen.getByLabelText('Departure date'), { target: { value: DEP } });
    await userEvent.type(screen.getByLabelText('Alert me at or below'), '4000');
    await userEvent.click(screen.getByRole('button', { name: /create alert/i }));

    await waitFor(() => expect(screen.getByText(/DEL → BOM/)).toBeInTheDocument());
    expect(flightCheckService.createAlert).toHaveBeenCalledWith(expect.objectContaining({ from_airport: 'DEL', to_airport: 'BOM', depart_date: DEP, target_price: 4000 }));

    await userEvent.click(screen.getByRole('button', { name: /remove/i }));
    await waitFor(() => expect(flightCheckService.removeAlert).toHaveBeenCalledWith('a1'));
  });
});
