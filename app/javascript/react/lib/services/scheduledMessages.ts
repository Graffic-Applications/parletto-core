import api from "../api";
import { ScheduledMessage } from "../../types";

type ScheduledMessageResponse = {
  success: true;
  scheduled_message: ScheduledMessage;
};

export const scheduledMessagesService = {
  // The current user's pending ones in the channel, soonest first
  list: (channelId: number) =>
    api.get<{ success: true; scheduled_messages: ScheduledMessage[] }>(
      `/api/v1/channels/${channelId}/scheduled_messages`,
    ),

  create: (channelId: number, content: string, sendAt: Date) =>
    api.post<ScheduledMessageResponse>(
      `/api/v1/channels/${channelId}/scheduled_messages`,
      { content, send_at: sendAt.toISOString() },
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
