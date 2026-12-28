import api from '../api';

export interface MessageSearchResult {
  id: number;
  created_at: string;
  // Set for thread replies, null for top-level messages
  thread_root_id: number | null;
  // The message's text without its files, which are in `files`
  excerpt: string;
  files?: { id: number; filename: string; content_type: string }[];
  channel: {
    id: number;
    name: string;
    kind: 'public_channel' | 'private_channel' | 'direct_message';
  };
  user: { id: number; name: string; photo_url?: string | null };
}

// The filters the server found in the query. A channel
// that matches none of the user's channels has a null id. `dm` is the name
// from `in:@name`; dates are YYYY-MM-DD, `during` YYYY-MM or YYYY.
export interface MessageSearchFilters {
  channel: { id: number | null; name: string } | null;
  dm?: string | null;
  from: string | null;
  before?: string | null;
  after?: string | null;
  on?: string | null;
  during?: string | null;
  is_thread?: boolean;
  has_link?: boolean;
  has_file?: boolean;
  has_image?: boolean;
  has_pin?: boolean;
  has_reaction?: boolean;
}

export interface MessageSearchResponse {
  query: string;
  // What the messages were matched on: the query without its filters
  text?: string;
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
