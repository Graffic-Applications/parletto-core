import api from "../api";

export interface UnreadMessage {
  id: number;
  // A reply also sent to the channel (PCORE-230) opens in its thread
  thread_root_id: number | null;
  excerpt: string;
  created_at: string;
  user: { id: number | null; name: string };
}

// A channel or DM with unread messages (PCORE-235)
export interface UnreadGroup {
  id: number;
  name: string;
  kind: "public_channel" | "private_channel" | "direct_message";
  starred: boolean;
  unread_count: number;
  // Unread messages after the first 20, seen in the channel itself
  more_count: number;
  // Oldest first, after the user's read point
  messages: UnreadMessage[];
}

export const unreadsService = {
  // Starred first, then the newest message first
  list: () => api.get<{ groups: UnreadGroup[] }>("/api/v1/unreads"),
};
