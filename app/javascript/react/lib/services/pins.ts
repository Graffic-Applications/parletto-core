import api from "../api";
import { Pin } from "../../types";

export const pinsService = {
  // Newest pin first
  list: (channelId: number) =>
    api.get<{ success: true; pins: Pin[] }>(`/api/v1/channels/${channelId}/pins`),

  pin: (channelId: number, messageId: number) =>
    api.post<{ success: true; pin: Pin }>(`/api/v1/channels/${channelId}/pins`, {
      message_id: messageId,
    }),

  unpin: (channelId: number, messageId: number) =>
    api.delete<{ success: true }>(
      `/api/v1/channels/${channelId}/pins/${messageId}`
    ),
};
