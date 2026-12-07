const BASE_URL = import.meta.env.VITE_API_URL || '/api';

async function request(path, options = {}) {
  const res = await fetch(`${BASE_URL}${path}`, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...options.headers },
    ...options,
  });

  if (res.status === 401) {
    if (!window.location.pathname.includes('/login')) {
      window.location.href = '/login';
    }
    return;
  }

  if (!res.ok) {
    const text = await res.text();
    let message = 'Request failed';
    try { message = JSON.parse(text).error || message; } catch { message = text || message; }
    throw new Error(message);
  }

  return res.json();
}

export const api = {
  // Auth
  login: (email, password) => request('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) }),
  logout: () => request('/auth/logout', { method: 'POST' }),
  me: () => request('/auth/me'),
  changePassword: (currentPassword, newPassword) => request('/auth/password', { method: 'PATCH', body: JSON.stringify({ currentPassword, newPassword }) }),

  // Tickets
  getTickets: () => request('/tickets'),
  getTicket: (id) => request(`/tickets/${id}`),
  createTicket: (data) => request('/tickets', { method: 'POST', body: JSON.stringify(data) }),
  updateTicket: (id, data) => request(`/tickets/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteTicket: (id) => request(`/tickets/${id}`, { method: 'DELETE' }),

  // Comments
  addComment: (ticketId, body) => request(`/tickets/${ticketId}/comments`, { method: 'POST', body: JSON.stringify({ body }) }),

  // AI
  improveText: (text) => request('/ai/correct', { method: 'POST', body: JSON.stringify({ text }) }),

  // Users
  getUsers: () => request('/users'),
  createUser: (data) => request('/users', { method: 'POST', body: JSON.stringify(data) }),
  updateUser: (id, data) => request(`/users/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  toggleDisableUser:(id) => request(`/users/${id}/disable`, { method: 'PATCH' }),
  deleteUser: (id) => request(`/users/${id}`, { method: 'DELETE' }),

  // Suppliers (admin only)
  getSuppliers: () => request('/suppliers'),
  createSupplier: (data) => request('/suppliers', { method: 'POST', body: JSON.stringify(data) }),
  updateSupplier: (id, data) => request(`/suppliers/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteSupplier: (id) => request(`/suppliers/${id}`, { method: 'DELETE' }),

  // Invoices (admin only)
  getInvoices: () => request('/invoices'),
  createInvoice: (data) => request('/invoices', { method: 'POST', body: JSON.stringify(data) }),
  updateInvoice: (id, data) => request(`/invoices/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteInvoice: (id) => request(`/invoices/${id}`, { method: 'DELETE' }),

  // CW Compass (admin only)
  getCompass: () => request('/compass'),
  syncCompass: () => request('/compass/sync', { method: 'POST' }),

  // Timer
  getTimer: (id) => request(`/tickets/${id}/timer`),
  startTimer: (id) => request(`/tickets/${id}/start`, { method: 'POST' }),
  pauseTimer: (id, reason) => request(`/tickets/${id}/pause`, { method: 'POST', body: JSON.stringify({ reason }) }),
  finishTicket: (id, data) => request(`/tickets/${id}/finish`, { method: 'POST', body: JSON.stringify(data) }),
  addTime: (id, minutes, note) => request(`/tickets/${id}/time`, { method: 'POST', body: JSON.stringify({ minutes, note }) }),

  // Recurring checks
  getChecks: () => request('/checks'),
  createCheck: (data) => request('/checks', { method: 'POST', body: JSON.stringify(data) }),
  updateCheck: (id, data) => request(`/checks/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteCheck: (id) => request(`/checks/${id}`, { method: 'DELETE' }),

  // Reports
  getMyDay: () => request('/reports/myday'),
  getWeekReport: (start) => request(`/reports/week${start ? `?start=${start}` : ''}`),

  // Departments, their contacts and their portal login (agents and admins)
  getDepartments: () => request('/departments'),
  createDepartment: (name) => request('/departments', { method: 'POST', body: JSON.stringify({ name }) }),
  getSections: () => request('/departments/sections'),
  createSection: (name) => request('/departments/sections', { method: 'POST', body: JSON.stringify({ name }) }),
  updateSection: (id, data) => request(`/departments/sections/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  updateDepartment: (id, data) => request(`/departments/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  getDepartmentContacts: (id) => request(`/departments/${id}/contacts`),
  addDepartmentContact: (id, data) => request(`/departments/${id}/contacts`, { method: 'POST', body: JSON.stringify(data) }),
  createPortalLogin: (deptId, data) => request(`/departments/${deptId}/login`, { method: 'POST', body: JSON.stringify(data) }),
  updatePortalLogin: (userId, data) => request(`/departments/login/${userId}`, { method: 'PATCH', body: JSON.stringify(data) }),

  // Agent rotation (read: everyone signed in; changes: admin)
  getRotation: () => request('/rotation'),
  updateRotationDept: (id, data) => request(`/rotation/departments/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  switchRotation: () => request('/rotation/switch', { method: 'POST' }),
  skipRotation: (skip) => request('/rotation/skip', { method: 'POST', body: JSON.stringify({ skip }) }),
  pauseRotation: (paused) => request('/rotation/pause', { method: 'POST', body: JSON.stringify({ paused }) }),
  setRotationDays: (days) => request('/rotation/schedule', { method: 'PATCH', body: JSON.stringify({ days }) }),

  // PC Health (admin only)
  getPcs: () => request('/pchealth'),
  getPc: (id) => request(`/pchealth/${id}`),
  getPcAssignees: () => request('/pchealth/assignees'),
  updatePc: (id, data) => request(`/pchealth/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  createPcTicket: (id, data) => request(`/pchealth/${id}/ticket`, { method: 'POST', body: JSON.stringify(data) }),
  resolvePcGap: (ticketId, data) => request(`/pchealth/gaps/${ticketId}`, { method: 'POST', body: JSON.stringify(data) }),
  excludePcCheck: (id, data) => request(`/pchealth/${id}/exclusions`, { method: 'POST', body: JSON.stringify(data) }),
  removePcExclusion: (id, exId) => request(`/pchealth/${id}/exclusions/${exId}`, { method: 'DELETE' }),

  // Department portal (portal logins only)
  portalContacts: () => request('/portal/contacts'),
  portalAddContact: (data) => request('/portal/contacts', { method: 'POST', body: JSON.stringify(data) }),
  portalUpdateContact: (id, data) => request(`/portal/contacts/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  portalTickets: () => request('/portal/tickets'),
  portalTicket: (id) => request(`/portal/tickets/${id}`),
  portalRaise: (data) => request('/portal/tickets', { method: 'POST', body: JSON.stringify(data) }),
  portalComment: (id, body, contactId) => request(`/portal/tickets/${id}/comments`, { method: 'POST', body: JSON.stringify({ body, contactId }) }),
};
