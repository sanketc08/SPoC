import {
  ActorIdentity,
  AllocationRequest,
  AppState,
  Client,
  PortalSettings,
  Project,
  RoleDefinition,
  RolePermissionItem,
  ServiceChildItem,
  SosRequest,
  Ticket,
  TravelRequest,
  User,
} from '../types';

const TOKEN_STORAGE_KEY = 'spoc_auth_token';

export function getAuthToken(): string | null {
  return sessionStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setAuthToken(token: string | null) {
  if (token) {
    sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
  } else {
    sessionStorage.removeItem(TOKEN_STORAGE_KEY);
  }
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  _actor?: ActorIdentity
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const token = getAuthToken();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(path, { ...options, headers });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && path !== '/api/auth/login') {
      setAuthToken(null);
      window.dispatchEvent(new CustomEvent('spoc:unauthorized', { detail: body.error }));
    }
    const err = new Error(body.error || `Request failed (${res.status})`) as Error & {
      status?: number;
      latest?: unknown;
      code?: string;
    };
    err.status = res.status;
    err.latest = body.latest;
    err.code = body.code;
    throw err;
  }
  return body as T;
}

export const api = {
  getPublicConfig: () => request<{ themeId: string; currency: string }>('/api/public/config'),

  getState: () => request<{ state: AppState }>('/api/state'),

  listTickets: (params: { page?: number; limit?: number; status?: string; pri?: string; proj?: string; search?: string } = {}) => {
    const qs = new URLSearchParams();
    if (params.page) qs.set('page', String(params.page));
    if (params.limit) qs.set('limit', String(params.limit));
    if (params.status) qs.set('status', params.status);
    if (params.pri) qs.set('pri', params.pri);
    if (params.proj) qs.set('proj', params.proj);
    if (params.search) qs.set('search', params.search);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<{ tickets: Ticket[]; total: number; page: number; limit: number; totalPages: number }>(`/api/tickets${suffix}`);
  },

  getDirectorReport: () => request<Record<string, unknown>>('/api/reports/director'),

  login: async (identifier: string, password: string) => {
    const res = await request<{ actor: ActorIdentity; token: string; state: AppState | null }>(
      '/api/auth/login',
      {
        method: 'POST',
        body: JSON.stringify({ identifier, password }),
      }
    );
    if (res.token) setAuthToken(res.token);
    return res;
  },

  changePassword: async (currentPassword: string, newPassword: string) => {
    const res = await request<{ actor: ActorIdentity; token: string }>(
      '/api/auth/change-password',
      {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      }
    );
    if (res.token) setAuthToken(res.token);
    return res;
  },

  forgotPassword: (identifier: string) =>
    request<{ ok: boolean; message: string }>('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ identifier }),
    }),

  createTicket: (payload: Record<string, unknown>, actor: ActorIdentity) =>
    request<{ ticket: Ticket; state?: AppState }>(
      '/api/tickets',
      { method: 'POST', body: JSON.stringify(payload) },
      actor
    ),

  updateTicket: (
    id: string,
    payload: Partial<Ticket> & { expectedVersion: number; newRemark?: string },
    actor: ActorIdentity
  ) =>
    request<{ ticket: Ticket; state?: AppState }>(
      `/api/tickets/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: JSON.stringify(payload) },
      actor
    ),

  addComment: (id: string, text: string, internal: boolean, actor: ActorIdentity) =>
    request<{ ticket: Ticket; state?: AppState }>(
      `/api/tickets/${encodeURIComponent(id)}/comments`,
      { method: 'POST', body: JSON.stringify({ text, internal }) },
      actor
    ),

  addAttachment: (
    id: string,
    payload: { category: string; fileName?: string; size?: string; file?: File },
    actor: ActorIdentity
  ) => {
    if (payload.file) {
      const form = new FormData();
      form.append('category', payload.category);
      form.append('file', payload.file);
      return request<{ ticket: Ticket; state?: AppState }>(
        `/api/tickets/${encodeURIComponent(id)}/attachments`,
        { method: 'POST', body: form },
        actor
      );
    }
    return request<{ ticket: Ticket; state?: AppState }>(
      `/api/tickets/${encodeURIComponent(id)}/attachments`,
      { method: 'POST', body: JSON.stringify(payload) },
      actor
    );
  },

  downloadAttachment: async (ticketId: string, attachmentId: string, fileName: string) => {
    const token = getAuthToken();
    const res = await fetch(
      `/api/tickets/${encodeURIComponent(ticketId)}/attachments/${encodeURIComponent(attachmentId)}/download`,
      {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      }
    );
    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      throw new Error(errBody.error || 'Unable to download attachment file.');
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
  },

  logHours: (id: string, hours: number, actor: ActorIdentity) =>
    request<{ ticket: Ticket; state?: AppState }>(
      `/api/tickets/${encodeURIComponent(id)}/hours`,
      { method: 'POST', body: JSON.stringify({ hours }) },
      actor
    ),

  rateConsultant: (id: string, rating: number, comment: string, actor: ActorIdentity) =>
    request<{ ticket: Ticket; state?: AppState }>(
      `/api/tickets/${encodeURIComponent(id)}/rating`,
      { method: 'POST', body: JSON.stringify({ rating, comment }) },
      actor
    ),

  createUser: (payload: Partial<User> & { password?: string }, actor: ActorIdentity) =>
    request<{ user: User; temporaryPassword: string; state: AppState }>(
      '/api/users',
      { method: 'POST', body: JSON.stringify(payload) },
      actor
    ),

  updateUser: (id: string, payload: Partial<User>, actor: ActorIdentity) =>
    request<{ user: User; state: AppState }>(
      `/api/users/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: JSON.stringify(payload) },
      actor
    ),

  resetUserPassword: (id: string, actor: ActorIdentity) =>
    request<{ user: User; temporaryPassword: string; state: AppState }>(
      `/api/users/${encodeURIComponent(id)}/reset-password`,
      { method: 'POST', body: '{}' },
      actor
    ),

  createClient: (payload: Partial<Client> & { password?: string }, actor: ActorIdentity) =>
    request<{ client: Client; temporaryPassword: string; state: AppState }>(
      '/api/clients',
      { method: 'POST', body: JSON.stringify(payload) },
      actor
    ),

  updateClient: (id: string, payload: Partial<Client>, actor: ActorIdentity) =>
    request<{ client: Client; state: AppState }>(
      `/api/clients/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: JSON.stringify(payload) },
      actor
    ),

  resetClientPassword: (id: string, actor: ActorIdentity) =>
    request<{ client: Client; temporaryPassword: string; state: AppState }>(
      `/api/clients/${encodeURIComponent(id)}/reset-password`,
      { method: 'POST', body: '{}' },
      actor
    ),

  createProject: (payload: Partial<Project>, actor: ActorIdentity) =>
    request<{ project: Project; state: AppState }>(
      '/api/projects',
      { method: 'POST', body: JSON.stringify(payload) },
      actor
    ),

  updateProject: (id: string, payload: Partial<Project>, actor: ActorIdentity) =>
    request<{ project: Project; state: AppState }>(
      `/api/projects/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: JSON.stringify(payload) },
      actor
    ),

  createAllocationRequest: (
    payload: { projectId: string; consultantId: string; hours: number; reason: string },
    actor: ActorIdentity
  ) =>
    request<{ allocation: AllocationRequest; state: AppState }>(
      '/api/allocations',
      { method: 'POST', body: JSON.stringify(payload) },
      actor
    ),

  resolveAllocationRequest: (
    id: string,
    status: 'Approved' | 'Declined',
    actor: ActorIdentity
  ) =>
    request<{ allocation: AllocationRequest; state: AppState }>(
      `/api/allocations/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: JSON.stringify({ status }) },
      actor
    ),

  updateSettings: (payload: Partial<PortalSettings>, actor: ActorIdentity) =>
    request<{ settings: PortalSettings; state: AppState }>(
      '/api/settings',
      { method: 'PATCH', body: JSON.stringify(payload) },
      actor
    ),

  updateServiceConfig: (id: string, payload: Partial<ServiceChildItem>, actor: ActorIdentity) =>
    request<{ service: ServiceChildItem; state: AppState }>(
      `/api/services/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: JSON.stringify(payload) },
      actor
    ),

  createRole: (
    payload: { name: string; baseRole: string; permissions?: RolePermissionItem[] },
    actor: ActorIdentity
  ) =>
    request<{ role: RoleDefinition; state: AppState }>(
      '/api/roles',
      { method: 'POST', body: JSON.stringify(payload) },
      actor
    ),

  updateRole: (
    id: string,
    payload: {
      name?: string;
      baseRole?: string;
      serviceId?: string;
      settingsEnabled?: boolean;
      operateEnabled?: boolean;
      scopes?: string[];
      permissions?: RolePermissionItem[];
    },
    actor: ActorIdentity
  ) =>
    request<{ role: RoleDefinition; state: AppState }>(
      `/api/roles/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: JSON.stringify(payload) },
      actor
    ),

  resetDemo: (actor: ActorIdentity, confirmText = '') =>
    request<{ state: AppState; backupFile?: string }>(
      '/api/reset',
      { method: 'POST', body: JSON.stringify({ confirmText }) },
      actor
    ),

  createTravelRequest: (payload: Record<string, unknown>, actor: ActorIdentity) =>
    request<{ travelRequest: TravelRequest; state: AppState }>(
      '/api/travels',
      { method: 'POST', body: JSON.stringify(payload) },
      actor
    ),

  resolveTravelRequest: (id: string, status: 'Approved' | 'Declined', actor: ActorIdentity) =>
    request<{ travelRequest: TravelRequest; state: AppState }>(
      `/api/travels/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: JSON.stringify({ status }) },
      actor
    ),

  createSosRequest: (payload: Record<string, unknown>, actor: ActorIdentity) =>
    request<{ sosRequest: SosRequest; state: AppState }>(
      '/api/sos',
      { method: 'POST', body: JSON.stringify(payload) },
      actor
    ),

  resolveSosRequest: (
    id: string,
    payload: { status: 'Acknowledged' | 'Resolved'; resolutionNote?: string },
    actor: ActorIdentity
  ) =>
    request<{ sosRequest: SosRequest; state: AppState }>(
      `/api/sos/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: JSON.stringify(payload) },
      actor
    ),
};
