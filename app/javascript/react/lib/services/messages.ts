import api from '../api';
import { User } from '../../types';

export interface Message {
  id: number;
  content: string;
  user_id: number;
  channel_id: number;
  thread_root_id?: number;
  created_at: string;
  updated_at: string;
  user?: User;
  reactions?: Array<{
    emoji: string;
    users: Array<{ id: number; name: string }>;
  }>;
  reply_count?: number;
  edited?: boolean;
}

export interface MessagesResponse {
  success: true;
  html?: string;
  messages?: Message[];
  has_more: boolean;
  oldest_id?: number;
}

export const messagesService = {
  index: (channelId: number, beforeId?: number) =>
    api.get<MessagesResponse>(`/api/v1/channels/${channelId}/messages`, {
      before_id: beforeId,
    }),

  create: (channelId: number, data: { content: string }) =>
    api.post<{ success: true; message: Message; html?: string; redirect_url?: string }>(
      `/api/v1/channels/${channelId}/messages`,
      { message: data }
    ),

  update: (channelId: number, messageId: number, data: { content: string }) =>
    api.patch<{ success: true; message: Message; html: string }>(
      `/api/v1/channels/${channelId}/messages/${messageId}`,
      { message: data }
    ),

  delete: (channelId: number, messageId: number) =>
    api.delete<{ success: true; message: string }>(`/api/v1/channels/${channelId}/messages/${messageId}`),

  thread: (channelId: number, messageId: number) =>
    api.get<{ success: true; root_message: Message; replies: Message[] }>(`/api/v1/channels/${channelId}/messages/${messageId}/thread`),

  replies: (channelId: number, messageId: number, data: { content: string }) =>
    api.post<{ success: true; message: Message; html: string }>(
      `/api/v1/channels/${channelId}/messages/${messageId}/replies`,
      { message: data }
    ),

  addReaction: (channelId: number, messageId: number, emoji: string) =>
    api.post<{ success: true; message: Message }>(
      `/api/v1/channels/${channelId}/messages/${messageId}/reactions`,
      { emoji }
    ),

  removeReaction: (channelId: number, messageId: number, emoji: string) =>
    api.delete<{ success: true; message: Message }>(
      `/api/v1/channels/${channelId}/messages/${messageId}/reactions/${encodeURIComponent(emoji)}`
    ),

  markRead: (channelId: number, messageId: number) =>
    api.post<{ success: true }>(`/api/v1/channels/${channelId}/messages/${messageId}/mark_read`),

  toggleThreadMute: (channelId: number, messageId: number) =>
    api.patch<{ success: true; muted: boolean }>(
      `/api/v1/channels/${channelId}/messages/${messageId}/thread/mute`
    ),

  editHistory: (channelId: number, messageId: number) =>
    api.get<{
      success: true;
      current_version: { content: string; updated_at: string };
      edits: Array<{ content: string; edited_at: string }>;
    }>(`/api/v1/channels/${channelId}/messages/${messageId}/edit_history`),
};

