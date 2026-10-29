import api from "../api";

export interface ThreadMessage {
  id: number;
  excerpt: string;
  created_at: string;
  user: { id: number | null; name: string };
}

// A thread the user started or replied to (PCORE-234)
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
}

export interface ThreadsPage {
  threads: ThreadSummary[];
  page: number;
  has_more: boolean;
}

export const threadsService = {
  // Newest reply first, 30 a page
  list: (page = 1) => api.get<ThreadsPage>("/api/v1/threads", { page }),
  // How many of them have new replies, for the sidebar dot
  unread: () => api.get<{ unread_threads: number }>("/api/v1/threads/unread"),
};
