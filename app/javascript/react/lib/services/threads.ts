import api from "../api";

export interface ThreadMessage {
  id: number;
  excerpt: string;
  created_at: string;
  user: { id: number | null; name: string };
}

// A thread the user started or replied to
export interface ThreadSummary {
  // The root message's id
  id: number;
  channel: {
    id: number;
    name: string;
    kind: "public_channel" | "private_channel" | "direct_message";
  };
  root: ThreadMessage;
  last_reply: ThreadMessage;
  reply_count: number;
  // Replies from others since the user last opened the thread
  new_reply_count: number;
  // The oldest of them, where the row opens the thread; null without any
  first_new_reply_id: number | null;
  // Whether the row offers "Reply…": not in archived channels or Parletto's DM
  replies_open: boolean;
  // Whether the user turned the thread's notifications off: the row menu's
  // "Thread notifications" (PCORE-871)
  muted?: boolean;
}

export interface ThreadsPage {
  threads: ThreadSummary[];
  page: number;
  has_more: boolean;
}

export const threadsService = {
  // Newest reply first, 30 a page
  list: (page = 1) => api.get<ThreadsPage>("/api/v1/threads", { page }),
  // How many of them have new replies, and how many of those replies
  // mention the user, for the sidebar's Threads item
  unread: () =>
    api.get<{ unread_threads: number; unread_mentions: number }>(
      "/api/v1/threads/unread"
    ),
};
