import api from "../api";
import { ScheduledMessage } from "../../types";

type ScheduledMessageResponse = {
  success: true;
  scheduled_message: ScheduledMessage;
};

export const scheduledMessagesService = {
  // The current user's pending ones in the channel, or in one of its
  // threads, soonest first
  list: (channelId: number, threadRootId?: number) =>
    api.get<{ success: true; scheduled_messages: ScheduledMessage[] }>(
      `/api/v1/channels/${channelId}/scheduled_messages`,
      threadRootId !== undefined ? { thread_root_id: threadRootId } : undefined,
    ),

  // The current user's pending ones in every channel and DM of the
  // organization, threads included, soonest first, each with its channel
  listAll: () =>
    api.get<{ success: true; scheduled_messages: ScheduledMessage[] }>(
      "/api/v1/scheduled_messages",
    ),

  // With a threadRootId, a reply in that thread
  create: (
    channelId: number,
    content: string,
    sendAt: Date,
    thread: { threadRootId?: number; alsoInChannel?: boolean } = {},
  ) =>
    api.post<ScheduledMessageResponse>(
      `/api/v1/channels/${channelId}/scheduled_messages`,
      {
        content,
        send_at: sendAt.toISOString(),
        ...(thread.threadRootId !== undefined && {
          thread_root_id: thread.threadRootId,
          ...(thread.alsoInChannel && { also_in_channel: true }),
        }),
      },
    ),

  update: (id: number, changes: { content?: string; sendAt?: Date }) =>
    api.patch<ScheduledMessageResponse>(`/api/v1/scheduled_messages/${id}`, {
      ...(changes.content !== undefined && { content: changes.content }),
      ...(changes.sendAt && { send_at: changes.sendAt.toISOString() }),
    }),

  sendNow: (id: number) =>
    api.post<{ success: true; message_id: number }>(
      `/api/v1/scheduled_messages/${id}/send_now`,
    ),

  cancel: (id: number) =>
    api.delete<{ success: true }>(`/api/v1/scheduled_messages/${id}`),
};
