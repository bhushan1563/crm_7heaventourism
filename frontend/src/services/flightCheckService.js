import api from './api';

// Flight Check relays to a separate flight-check microservice (see flight-service/README.md). Every call answers
// { success, data|message }; if the service is not configured, `message` says so instead of throwing.
export const flightCheckService = {
  search: async (payload) => (await api.post('/flight-check/search', payload, { timeout: 45000 })).data,
  compare: async (payload) => (await api.post('/flight-check/compare', payload, { timeout: 45000 })).data,
  calendar: async (payload) => (await api.post('/flight-check/calendar', payload, { timeout: 45000 })).data,
  history: async (params = {}) => (await api.get('/flight-check/history', { params })).data,
  listAlerts: async () => (await api.get('/flight-check/alerts')).data,
  createAlert: async (payload) => (await api.post('/flight-check/alerts', payload)).data,
  removeAlert: async (id) => (await api.delete(`/flight-check/alerts/${id}`)).data
};

export default flightCheckService;
