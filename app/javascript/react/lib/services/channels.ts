import api from "../api";

export interface Channel {
  id: number;
  name: string;
  kind: "public_channel" | "private_channel" | "direct_message";
  organization_id: number;
  archived: boolean;
  archived_at?: string;
  deleted: boolean;
  deleted_at?: string;
  created_at: string;
  updated_at: string;
}

export interface ChannelMembership {
  id: number;
  channel_id: number;
  user_id: number;
  muted: boolean;
  last_read_at?: string;
}

export interface ChannelWithMembership extends Channel {
  membership?: ChannelMembership;
  last_read_at?: string;
  unread_count?: number;
}

export const channelsService = {
  list: () => api.get<{ channels: Channel[] }>("/api/v1/channels"),

  show: (id: number) =>
    api.get<{ channel: ChannelWithMembership; messages: any[] }>(
      `/api/v1/channels/${id}`
    ),

  create: (data: { name: string; kind?: string; member_ids?: number[] }) =>
    api.post<{ success: true; channel: Channel; redirect_url: string }>(
      "/api/v1/channels",
      data
    ),

  update: (id: number, data: { name?: string }) =>
    api.patch<{ success: true; channel: Channel }>(
      `/api/v1/channels/${id}`,
      data
    ),

  delete: (id: number) =>
    api.delete<{ success: true; message: string }>(`/api/v1/channels/${id}`),

  archive: (id: number) =>
    api.patch<{ success: true; message: string }>(
      `/api/v1/channels/${id}/archive`
    ),

  unarchive: (id: number) =>
    api.patch<{ success: true; message: string }>(
      `/api/v1/channels/${id}/unarchive`
    ),

  join: (id: number) =>
    api.post<{ success: true; redirect_url: string }>(
      `/api/v1/channels/${id}/join`
    ),

  leave: (id: number) =>
    api.delete<{ success: true; message: string }>(
      `/api/v1/channels/${id}/leave`
    ),

  toggleMute: (id: number) =>
    api.patch<{ success: true; muted: boolean }>(
      `/api/v1/channels/${id}/toggle_mute`
    ),

  members: (id: number) =>
    api.get<Array<{ id: number; name: string; email: string }>>(
      `/api/v1/channels/${id}/members`
    ),

  search: (query: string) =>
    api.get<{ channels: Channel[] }>("/api/v1/channels/search", { q: query }),

  checkExistingDM: (memberIds: number[]) => {
    const params: Record<string, string> = {};
    memberIds.forEach((id, index) => {
      params[`member_ids[${index}]`] = String(id);
    });
    return api.get<{
      exists: boolean;
      channel_id?: number;
      messages?: any[];
      oldest_message_id?: number;
      has_more_messages?: boolean;
      show_new_messages_demarcation?: boolean;
      last_read_at?: string;
    }>("/dms/check_existing", params);
  },

  createDM: (data: { member_ids: number[]; message?: { content: string } }) =>
    api.post<{ success: true; redirect_url: string; channel_id: number }>(
      "/dms",
      data
    ),

  directMessages: () =>
    api.get<{ channels: Channel[] }>("/api/v1/channels/direct_messages"),
};
