import api from "../api";

export interface SentMessage {
  id: number;
  created_at: string;
  // Set for thread replies, null for top-level messages
  thread_root_id: number | null;
  // The message's plain text, cut short
  excerpt: string;
  channel: { id: number; name: string; kind: string };
}

export interface SentMessagesResponse {
  success: true;
  // Newest first, 30 a page
  messages: SentMessage[];
  has_more: boolean;
  // Cursor for the next (older) page, null on the last page
  next_before: string | null;
}

export const sentMessagesService = {
  // The current user's own messages in every channel and DM of the
  // organization they can see, threads included (PCORE-816)
  list: (before?: string) =>
    api.get<SentMessagesResponse>(
      "/api/v1/messages/sent",
      before ? { before } : undefined,
    ),
};
