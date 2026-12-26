import api from './api';

// HR Management: thin wrappers over /api/hr/*. Every call answers { success, data|message }, same as the rest of the app.
export const hrService = {
  getMyOnboarding: async () => (await api.get('/hr/onboarding/me')).data,
  submitOnboarding: async (payload) => (await api.post('/hr/onboarding', payload)).data,
  listPendingOnboarding: async () => (await api.get('/hr/onboarding/pending')).data,
  decideOnboarding: async (userId, payload) => (await api.patch(`/hr/onboarding/${userId}/decide`, payload)).data,
  listDepartments: async () => (await api.get('/hr/departments')).data,
  createDepartment: async (payload) => (await api.post('/hr/departments', payload)).data,
  deleteDepartment: async (id) => (await api.delete(`/hr/departments/${id}`)).data,

  checkIn: async (location) => (await api.post('/hr/attendance/check-in', location || {})).data,
  checkOut: async (location) => (await api.post('/hr/attendance/check-out', location || {})).data,
  getTodayAttendance: async () => (await api.get('/hr/attendance/today')).data,
  getMyAttendance: async (month) => (await api.get('/hr/attendance/me', { params: month ? { month } : {} })).data,
  getAttendanceReport: async (params) => (await api.get('/hr/attendance/report', { params })).data,
  correctAttendance: async (id, payload) => (await api.patch(`/hr/attendance/${id}`, payload)).data,
  getLoginActivity: async (params) => (await api.get('/hr/attendance/login-activity', { params })).data,
  deleteLoginActivity: async (payload) => (await api.delete('/hr/attendance/login-activity', { data: payload })).data,
  deleteAttendance: async (id) => (await api.delete(`/hr/attendance/${id}`)).data,

  createLeave: async (payload) => (await api.post('/hr/leave', payload)).data,
  getMyLeave: async () => (await api.get('/hr/leave/me')).data,
  getLeaveForApproval: async () => (await api.get('/hr/leave/for-approval')).data,
  decideLeave: async (id, payload) => (await api.patch(`/hr/leave/${id}/decide`, payload)).data,

  listEmployees: async () => (await api.get('/hr/employees')).data,
  updateEmployee: async (id, payload) => (await api.patch(`/hr/employees/${id}`, payload)).data,

  generatePayslip: async (payload) => (await api.post('/hr/payroll', payload)).data,
  getPayslipForm: async (userId) => (await api.get('/hr/payroll/form', { params: userId ? { userId } : {} })).data,
  listPayslips: async (userId) => (await api.get('/hr/payroll', { params: userId ? { userId } : {} })).data,
  emailPayslip: async (id) => (await api.post(`/hr/payroll/${id}/email`)).data,

  getMyHrReport: async (params) => (await api.get('/hr/reports/me', { params })).data,
  getTeamHrReport: async (params) => (await api.get('/hr/reports/team', { params })).data,

  listAnnouncements: async () => (await api.get('/hr/announcements')).data,
  createAnnouncement: async (payload) => (await api.post('/hr/announcements', payload)).data,
  updateAnnouncement: async (id, payload) => (await api.patch(`/hr/announcements/${id}`, payload)).data,
  deleteAnnouncement: async (id) => (await api.delete(`/hr/announcements/${id}`)).data,

  getHrSettings: async () => (await api.get('/hr/settings')).data,
  updateHrSettings: async (payload) => (await api.patch('/hr/settings', payload)).data,
  sendTestEmail: async () => (await api.post('/hr/settings/test-email')).data,
  // Every table of the app, for the Admin's "Download all app data" (a big answer: allow it a few minutes).
  getAllAppData: async () => (await api.get('/data-export', { timeout: 300000 })).data,

  listChatPeople: async () => (await api.get('/hr/chat/people')).data,
  listThreads: async () => (await api.get('/hr/chat/threads')).data,
  createThread: async (payload) => (await api.post('/hr/chat/threads', payload)).data,
  listMessages: async (threadId, before) => (await api.get(`/hr/chat/threads/${threadId}/messages`, { params: before ? { before } : {} })).data,
  sendMessage: async (threadId, payload) => (await api.post(`/hr/chat/threads/${threadId}/messages`, payload)).data,
  markThreadRead: async (threadId) => (await api.patch(`/hr/chat/threads/${threadId}/read`)).data,
  deleteMessage: async (threadId, messageId) => (await api.delete(`/hr/chat/threads/${threadId}/messages/${messageId}`)).data,
  removeThread: async (threadId) => (await api.delete(`/hr/chat/threads/${threadId}`)).data,
  setThreadMuted: async (threadId, muted) => (await api.patch(`/hr/chat/threads/${threadId}/mute`, { muted })).data,
  setThreadPinned: async (threadId, pinned) => (await api.patch(`/hr/chat/threads/${threadId}/pin`, { pinned })).data,
  clearThread: async (threadId) => (await api.post(`/hr/chat/threads/${threadId}/clear`)).data,
  updateThread: async (threadId, payload) => (await api.patch(`/hr/chat/threads/${threadId}`, payload)).data,
  adminListThreads: async () => (await api.get('/hr/chat/admin/threads')).data,
  adminListMessages: async (threadId) => (await api.get(`/hr/chat/admin/threads/${threadId}/messages`)).data,
  adminDeleteThread: async (threadId) => (await api.delete(`/hr/chat/admin/threads/${threadId}`)).data,
  adminDeleteMessage: async (threadId, messageId) => (await api.delete(`/hr/chat/admin/threads/${threadId}/messages/${messageId}`)).data,

  getMyTasks: async () => (await api.get('/hr/tasks/me')).data,
  listAllTasks: async (params) => (await api.get('/hr/tasks', { params })).data,
  createTask: async (payload) => (await api.post('/hr/tasks', payload)).data,
  updateTask: async (id, payload) => (await api.patch(`/hr/tasks/${id}`, payload)).data,
  updateTaskStatus: async (id, status, comment) => (await api.patch(`/hr/tasks/${id}/status`, { status, ...(comment ? { comment } : {}) })).data,
  deleteTask: async (id) => (await api.delete(`/hr/tasks/${id}`)).data
};

export default hrService;
