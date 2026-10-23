import api from '../api';

export interface MessageSearchResult {
  id: number;
  created_at: string;
  // Set for thread replies, null for top-level messages
  thread_root_id: number | null;
  excerpt: string;
  channel: {
    id: number;
    name: string;
    kind: 'public_channel' | 'private_channel' | 'direct_message';
  };
  user: { id: number; name: string };
}

export interface MessageSearchResponse {
  query: string;
  messages: MessageSearchResult[];
}

export const messageSearchService = {
  search: (query: string) =>
    api.get<MessageSearchResponse>('/api/v1/messages/search', { q: query }),
};
