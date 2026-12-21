import api from './api';

// In-app notifications + Web Push subscriptions: thin wrappers over /api/hr/notifications/*.
export const notificationService = {
  list: async () => (await api.get('/hr/notifications')).data,
  markRead: async (id) => (await api.patch(`/hr/notifications/${id}/read`)).data,
  getPrefs: async () => (await api.get('/hr/notifications/prefs')).data,
  updatePrefs: async (prefs) => (await api.patch('/hr/notifications/prefs', prefs)).data,
  testPush: async () => (await api.post('/hr/notifications/push-test')).data,
  seen: async (link) => (await api.post('/hr/notifications/seen', { link })).data,
  remove: async (id) => (await api.delete(`/hr/notifications/${id}`)).data,
  clearAll: async () => (await api.delete('/hr/notifications')).data,
  markAllRead: async () => (await api.patch('/hr/notifications/read-all')).data,
  subscribePush: async (subscription) => (await api.post('/hr/notifications/push-subscribe', { subscription })).data,
  unsubscribePush: async (endpoint) => (await api.delete('/hr/notifications/push-subscribe', { data: { endpoint } })).data
};

export default notificationService;
