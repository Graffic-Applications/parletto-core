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

// The filters the server found in the query (PCORE-200, PCORE-205). A channel
// that matches none of the user's channels has a null id. `dm` is the name
// from `in:@name`; dates are YYYY-MM-DD.
export interface MessageSearchFilters {
  channel: { id: number | null; name: string } | null;
  dm?: string | null;
  from: string | null;
  before?: string | null;
  after?: string | null;
  has_link?: boolean;
}

export interface MessageSearchResponse {
  query: string;
  filters: MessageSearchFilters;
  messages: MessageSearchResult[];
  has_more: boolean;
  // Cursor for the next (older) page, null on the last page
  next_before: string | null;
}

// The browser's time zone, so before:/after: days start at local midnight
const timeZone = (): string | undefined => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
};

export const messageSearchService = {
  search: (query: string, before?: string) => {
    const params: Record<string, string> = { q: query };
    if (before) params.before = before;
    const tz = timeZone();
    if (tz) params.tz = tz;
    return api.get<MessageSearchResponse>('/api/v1/messages/search', params);
  },
};
