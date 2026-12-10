import { config } from '../config/env.js';

// Thin proxy to the separate Python flight-check service (see flight-service/README.md). This app never talks
// to Google Flights itself - it only forwards a request to that service and relays its answer, in the same
// { success, data|message } envelope every other screen in this app uses.

const fail = (res, message) => res.status(200).json({ success: false, message });

const notConfigured = (res) =>
  fail(res, 'Flight Check is not configured yet. Ask an administrator to set FLIGHT_SERVICE_URL (see flight-service/README.md).');

/** Calls the flight service; never throws - returns { ok: true, data } or { ok: false, message }. */
const callService = async (path, { method = 'GET', body, query } = {}) => {
  if (!config.flightServiceUrl) return { ok: false, notConfigured: true };

  const url = new URL(config.flightServiceUrl + path);
  if (query) for (const [key, value] of Object.entries(query)) if (value !== undefined && value !== null) url.searchParams.set(key, value);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.flightServiceTimeoutMs);
  try {
    const res = await fetch(url, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal
    });
    const payload = await res.json().catch(() => null);
    if (!res.ok) {
      return { ok: false, message: payload?.message || `The flight-check service answered with an error (HTTP ${res.status}).` };
    }
    return { ok: true, data: payload };
  } catch (err) {
    if (err.name === 'AbortError') return { ok: false, message: 'The flight-check service took too long to answer. Please try again.' };
    return { ok: false, message: 'Could not reach the flight-check service. It may not be running - see flight-service/README.md.' };
  } finally {
    clearTimeout(timer);
  }
};

const relay = async (res, path, opts) => {
  const result = await callService(path, opts);
  if (result.notConfigured) return notConfigured(res);
  if (!result.ok) return fail(res, result.message);
  res.json({ success: true, data: result.data });
};

export const search = async (req, res) => relay(res, '/flights/search', { method: 'POST', body: req.body });
export const compare = async (req, res) => relay(res, '/flights/compare', { method: 'POST', body: req.body });
export const calendar = async (req, res) => relay(res, '/flights/calendar', { method: 'POST', body: req.body });
export const history = async (req, res) =>
  relay(res, '/flights/history', { query: { from_airport: req.query.from_airport, to_airport: req.query.to_airport, limit: req.query.limit } });

/** Alerts always belong to the signed-in user - never trust a user_id the client sent. */
export const createAlert = async (req, res) => relay(res, '/flights/alerts', { method: 'POST', body: { ...req.body, user_id: String(req.user._id) } });
export const listAlerts = async (req, res) => relay(res, `/flights/alerts/${String(req.user._id)}`);
export const deleteAlert = async (req, res) =>
  relay(res, `/flights/alerts/${encodeURIComponent(req.params.id)}`, { method: 'DELETE', query: { user_id: String(req.user._id) } });
