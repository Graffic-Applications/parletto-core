import api from '../api';

// Where the current user is signed in (PCORE-273)
export interface SignedInSession {
  id: number;
  user_agent: string | null;
  ip_address: string | null;
  created_at: string;
  last_seen_at: string;
  current: boolean;
}

export const sessionsService = {
  // Active sessions, newest last seen first
  list: () => api.get<{ sessions: SignedInSession[] }>('/api/v1/sessions'),

  // Another session; the current one is a 422 (use Logout)
  destroy: (id: number) => api.delete<{ success: true }>(`/api/v1/sessions/${id}`),

  destroyOthers: () =>
    api.delete<{ success: true; signed_out: number }>('/api/v1/sessions'),
};
