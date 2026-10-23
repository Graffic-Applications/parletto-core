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
  has_more: boolean;
  // Cursor for the next (older) page, null on the last page
  next_before: string | null;
}

export const messageSearchService = {
  search: (query: string, before?: string) =>
    api.get<MessageSearchResponse>(
      '/api/v1/messages/search',
      before ? { q: query, before } : { q: query }
    ),
};
