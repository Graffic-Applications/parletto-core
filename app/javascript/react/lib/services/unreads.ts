import api from "../api";
import type { NotificationData } from "../../contexts/NotificationsContext";

export interface UnreadMessage {
  id: number;
  // A reply opens in its thread
  thread_root_id: number | null;
  // A reply only in its thread, not also sent to the channel
  in_thread_only: boolean;
  excerpt: string;
  created_at: string;
  user: { id: number | null; name: string };
}

// A channel or DM with unread messages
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

export interface UnreadsResponse {
  groups: UnreadGroup[];
  // The badges as of this list, an "unread_counts" cable payload
  unread_counts?: NotificationData;
}

export const unreadsService = {
  // Starred first, then the newest message first
  list: () => api.get<UnreadsResponse>("/api/v1/unreads"),
};
