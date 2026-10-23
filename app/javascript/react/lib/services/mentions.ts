import api from '../api';

export interface Mention {
  id: number;
  message_id: number;
  channel_id: number;
  user_id: number;
  created_at: string;
  message?: {
    id: number;
    thread_root_id: number | null;
    content: string;
    created_at: string;
    channel: {
      id: number;
      name: string;
    };
    user: {
      id: number;
      name: string;
    };
  };
}

export const mentionsService = {
  list: () => api.get<{ mentions: Mention[] }>('/api/v1/mentions'),
};

