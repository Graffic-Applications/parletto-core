import api from "../api";
import { Bot } from "../../types";

// Bots of the current organization (PCORE-254), for owners
export const botsService = {
  list: () => api.get<{ success: true; bots: Bot[] }>("/api/v1/bots"),

  // Multipart, so the avatar can come along
  create: (data: { name: string; avatar?: File | null }) => {
    const formData = new FormData();
    formData.append("bot[name]", data.name);
    if (data.avatar) formData.append("bot[avatar]", data.avatar);
    return api.post<{ success: true; bot: Bot }>("/api/v1/bots", formData);
  },

  revoke: (id: number) => api.delete<{ success: true }>(`/api/v1/bots/${id}`),

  addChannel: (id: number, channelId: number) =>
    api.post<{ success: true; bot: Bot }>(`/api/v1/bots/${id}/channels`, {
      channel_id: channelId,
    }),

  removeChannel: (id: number, channelId: number) =>
    api.delete<{ success: true; bot: Bot }>(
      `/api/v1/bots/${id}/channels/${channelId}`,
    ),
};
