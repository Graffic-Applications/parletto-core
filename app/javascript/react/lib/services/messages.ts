import api from "../api";
import {
  Message,
  MessagesResponse,
  MessageUnfurl,
  ReactionUsers,
  ThreadResponse,
} from "../../types";
import { announceRecentEmoji } from "../utils/recentEmoji";
import type { UnresolvedMention } from "../unresolvedMentions";

// A send the server answers once per key, so a retry can't post twice
export interface SendOptions {
  idempotencyKey?: string;
  signal?: AbortSignal;
}

const sendRequestInit = (options?: SendOptions): RequestInit | undefined =>
  options && {
    signal: options.signal,
    headers: options.idempotencyKey
      ? { "Idempotency-Key": options.idempotencyKey }
      : undefined,
  };

export const messagesService = {
  index: (channelId: number, beforeId?: number) =>
    api.get<MessagesResponse>(
      `/api/v1/channels/${channelId}/messages`,
      beforeId !== undefined ? { before_id: beforeId } : undefined
    ),

  // The messages after afterId, oldest first: what was posted while the
  // cable was down. With changes, also the messages from changedFromId to
  // afterId edited or deleted at or after changedSince (a synced_at). limit
  // caps the page (the server's page size by default)
  after: (
    channelId: number,
    afterId: number,
    changes?: { changedSince: string; changedFromId: number },
    limit?: number
  ) =>
    api.get<MessagesResponse>(`/api/v1/channels/${channelId}/messages`, {
      after_id: afterId,
      ...(changes && {
        changed_since: changes.changedSince,
        changed_from_id: changes.changedFromId,
      }),
      ...(limit !== undefined && { limit }),
    }),

  // The page of history around one message, for message links
  around: (channelId: number, messageId: number) =>
    api.get<MessagesResponse>(`/api/v1/channels/${channelId}/messages`, {
      around: messageId,
    }),

  // "Jump to date": the page of history around the first message at or
  // after date (an ISO 8601 time with the user's offset)
  aroundDate: (channelId: number, date: string) =>
    api.get<MessagesResponse>(`/api/v1/channels/${channelId}/messages`, {
      around_date: date,
    }),

  // options: the Idempotency-Key a retry repeats, and the attempt's signal
  create: (
    channelId: number,
    data: { content: string },
    options?: SendOptions
  ) =>
    api.post<{
      success: true;
      message: Message;
      html?: string;
      redirect_url?: string;
      unresolved_mentions?: UnresolvedMention[];
    }>(
      `/api/v1/channels/${channelId}/messages`,
      { message: data },
      sendRequestInit(options)
    ),

  update: (channelId: number, messageId: number, data: { content: string }) =>
    api.patch<{
      success: true;
      message: Message;
      html: string;
      unresolved_mentions?: UnresolvedMention[];
    }>(
      `/api/v1/channels/${channelId}/messages/${messageId}`,
      { message: data }
    ),

  delete: (channelId: number, messageId: number) =>
    api.delete<{ success: true; message: string }>(
      `/api/v1/channels/${channelId}/messages/${messageId}`
    ),

  // The newest page of a thread's replies, the page before beforeId, or (for
  // a message link) everything from just before the reply `around` onwards.
  // afterId: the replies after that one, oldest first; with changes, also
  // the replies from changedFromId to afterId edited or deleted at or after
  // changedSince (a synced_at), as in after
  thread: (
    channelId: number,
    messageId: number,
    options: {
      beforeId?: number;
      around?: number;
      afterId?: number;
      changes?: { changedSince: string; changedFromId: number };
      limit?: number;
    } = {}
  ) =>
    api.get<ThreadResponse>(
      `/api/v1/channels/${channelId}/messages/${messageId}/thread`,
      options.afterId !== undefined
        ? {
            after_id: options.afterId,
            ...(options.changes && {
              changed_since: options.changes.changedSince,
              changed_from_id: options.changes.changedFromId,
            }),
            ...(options.limit !== undefined && { limit: options.limit }),
          }
        : options.beforeId !== undefined
          ? { before_id: options.beforeId }
          : options.around !== undefined
            ? { around: options.around }
            : undefined
    ),

  replies: (
    channelId: number,
    messageId: number,
    data: { content: string; also_in_channel?: boolean },
    options?: SendOptions
  ) =>
    api.post<{
      success: true;
      message: Message;
      html: string;
      unresolved_mentions?: UnresolvedMention[];
    }>(
      `/api/v1/channels/${channelId}/messages/${messageId}/replies`,
      { message: data },
      sendRequestInit(options)
    ),

  // The server puts emoji first in the person's recent emoji, which the
  // quick reactions mirror at once
  addReaction: (channelId: number, messageId: number, emoji: string) =>
    api
      .post<{ success: true; message: Message }>(
        `/api/v1/channels/${channelId}/messages/${messageId}/reactions`,
        { emoji }
      )
      .then((response) => {
        announceRecentEmoji(emoji);
        return response;
      }),

  // Everyone who reacted, by emoji, with photos: the message's reactions
  // carry the names only
  reactionUsers: (channelId: number, messageId: number) =>
    api.get<{ reactions: ReactionUsers[] }>(
      `/api/v1/channels/${channelId}/messages/${messageId}/reactions`
    ),

  removeReaction: (channelId: number, messageId: number, emoji: string) =>
    api.delete<{ success: true; message: Message }>(
      `/api/v1/channels/${channelId}/messages/${messageId}/reactions/${encodeURIComponent(emoji)}`
    ),

  // The author's × on the message's link preview; it doesn't come back
  // on a later edit that keeps the link
  removeLinkPreview: (channelId: number, messageId: number) =>
    api.delete<{ success: true; message: Message }>(
      `/api/v1/channels/${channelId}/messages/${messageId}/link_preview`
    ),

  // The card of a link to this message, for the current user; 404 when
  // they can't read its channel
  unfurl: (channelId: number, messageId: number) =>
    api.get<{ success: true; unfurl: MessageUnfurl }>(
      `/api/v1/channels/${channelId}/messages/${messageId}/unfurl`
    ),

  markRead: (channelId: number, messageId: number) =>
    api.post<{ success: true }>(
      `/api/v1/channels/${channelId}/messages/${messageId}/mark_read`
    ),

  // "Mark unread" from a channel message on
  markUnread: (channelId: number, messageId: number) =>
    api.post<{ success: true; unread_count: number; last_read_at: string }>(
      `/api/v1/channels/${channelId}/messages/${messageId}/mark_unread`
    ),

  // Forward to a channel or DM the user is in, with an optional comment
  forward: (messageId: number, channelId: number, comment: string) =>
    api.post<{ success: true; message: Message }>(
      `/api/v1/messages/${messageId}/forward`,
      { channel_id: channelId, comment }
    ),

  // With muted, sets that state rather than toggling
  toggleThreadMute: (channelId: number, messageId: number, muted?: boolean) =>
    api.patch<{ success: true; muted: boolean }>(
      `/api/v1/channels/${channelId}/messages/${messageId}/thread/mute`,
      muted === undefined ? undefined : { muted }
    ),

  // Follows the thread without replying, or unfollows it (PCORE-858)
  followThread: (channelId: number, messageId: number) =>
    api.post<{ success: true; following: boolean; muted: boolean }>(
      `/api/v1/channels/${channelId}/messages/${messageId}/follow`
    ),

  unfollowThread: (channelId: number, messageId: number) =>
    api.delete<{ success: true; following: boolean; muted: boolean }>(
      `/api/v1/channels/${channelId}/messages/${messageId}/follow`
    ),

  editHistory: (channelId: number, messageId: number) =>
    api.get<{
      success: true;
      current_version: { content: string; updated_at: string };
      edits: Array<{ content: string; edited_at: string }>;
    }>(`/api/v1/channels/${channelId}/messages/${messageId}/edit_history`),
};
