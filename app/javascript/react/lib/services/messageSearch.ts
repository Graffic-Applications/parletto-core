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

// The in:/from: filters the server found in the query (PCORE-200). A channel
// that matches none of the user's channels has a null id.
export interface MessageSearchFilters {
  channel: { id: number | null; name: string } | null;
  from: string | null;
}

export interface MessageSearchResponse {
  query: string;
  filters: MessageSearchFilters;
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
