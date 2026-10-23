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

export interface MentionsPage {
  mentions: Mention[];
  has_more: boolean;
  next_before: string | null;
}

export const mentionsService = {
  list: (before?: string) =>
    api.get<MentionsPage>('/api/v1/mentions', before ? { before } : undefined),
};

