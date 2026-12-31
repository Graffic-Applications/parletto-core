import api from "../api";
import {
  Channel,
  ChannelWithMembership,
  Message,
  NotificationLevel,
} from "../../types";

export type ChannelSearchResult = Channel & {
  member_count: number;
  is_member: boolean;
  score: number;
};

/** A DM of the current user, named after the other members. */
export type DirectMessageSearchResult = {
  id: number;
  name: string;
  score: number;
};

export const channelsService = {
  list: () => api.get<{ channels: Channel[] }>("/api/v1/channels"),

  show: (id: number) =>
    api.get<{ channel: ChannelWithMembership }>(`/api/v1/channels/${id}`),

  // Sent nested under "channel" because the API reads channel[private], and
  // "private" is not a Channel attribute, so JSON params wrapping would leave
  // it out.
  create: (data: {
    name: string;
    description?: string;
    private?: boolean;
    member_ids?: number[];
  }) =>
    api.post<{ success: true; channel: Channel; redirect_url: string }>(
      "/api/v1/channels",
      {
        channel: {
          name: data.name,
          description: data.description,
          private: data.private ? "1" : "0",
        },
        member_ids: data.member_ids,
      }
    ),

  // An empty description clears the topic
  update: (
    id: number,
    data: {
      name?: string;
      description?: string;
      member_ids?: number[];
      only_owners_can_post?: boolean;
      join_leave_messages_enabled?: boolean;
      // "Change to a private channel", one way: owners only
      private?: true;
    }
  ) =>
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

  // "Remove from channel": someone else, by an organization owner or the
  // channel's creator
  // "Make channel manager" and "Remove as channel manager" (PCORE-980)
  setManager: (id: number, userId: number, manager: boolean) =>
    api.patch<{
      success: true;
      user_id: number;
      manager: boolean;
      managers: { id: number; name: string }[];
    }>(`/api/v1/channels/${id}/members/${userId}`, { manager }),

  removeMember: (id: number, userId: number) =>
    api.delete<{ success: true; message: string }>(
      `/api/v1/channels/${id}/members/${userId}`
    ),

  // All messages, only mentions or muted, for the current user
  setNotificationLevel: (id: number, level: NotificationLevel) =>
    api.patch<{
      success: true;
      notification_level: NotificationLevel;
      muted: boolean;
    }>(`/api/v1/channels/${id}/notification_level`, { level }),

  // Stars or unstars it for the current user only
  star: (id: number, starred: boolean) =>
    api.patch<{
      success: true;
      starred: boolean;
      sidebar_section_id: number | null;
    }>(`/api/v1/channels/${id}/star`, { starred }),

  // "Close conversation" on a DM: off the user's sidebar until a message
  // arrives in it or they open it again (PCORE-827). A channel is a 422.
  close: (id: number) =>
    api.post<{ success: true; closed: true }>(`/api/v1/channels/${id}/close`),

  // The channel page opened it: switching back to its organization opens it
  // again (PCORE-619). 204 No Content.
  // A group DM's "Convert to a private channel" (PCORE-842): the same id,
  // now a private channel named +name+
  convertToChannel: (id: number, name: string) =>
    api.post<{ success: true; channel: Channel }>(
      `/api/v1/channels/${id}/convert_to_channel`,
      { name }
    ),

  visit: (id: number) => api.post<Response>(`/api/v1/channels/${id}/visit`),

  // Marks it read up to the message, never back: anything newer stays
  // unread (Catch up). 204 No Content.
  markReadUpTo: (id: number, messageId: number) =>
    api.post<Response>(`/api/v1/channels/${id}/mark_read`, {
      message_id: messageId,
    }),

  // Lists it under one of the user's sidebar sections, or back under
  // Channels with null
  setSidebarSection: (id: number, sidebarSectionId: number | null) =>
    api.patch<{
      success: true;
      sidebar_section_id: number | null;
      starred: boolean;
    }>(`/api/v1/channels/${id}/sidebar_section`, {
      sidebar_section_id: sidebarSectionId,
    }),

  // `includeAddable` adds, marked addable, the people and active
  // bots outside the channel, for someone who may add members to it
  members: (id: number, options?: { includeAddable?: boolean }) =>
    api.get<
      Array<{
        id: number;
        name: string;
        email?: string;
        guest?: boolean;
        bot?: boolean;
        addable?: boolean;
        // A channel manager (PCORE-980)
        manager?: boolean;
      }>
    >(
      `/api/v1/channels/${id}/members`,
      options?.includeAddable ? { include_addable: "true" } : undefined
    ),

  // `postable` (the forward dialog) keeps only the channels the
  // user can post in: theirs, private ones too, and none archived.
  // `includePrivate` (the top search box) adds the private
  // channels the user is in to the public ones
  search: (
    query: string,
    options?: { postable?: boolean; includePrivate?: boolean }
  ) =>
    api.get<{
      channels: ChannelSearchResult[];
      direct_messages: DirectMessageSearchResult[];
    }>("/api/v1/channels/search", {
      q: query,
      ...(options?.postable ? { postable: "true" } : {}),
      ...(options?.includePrivate ? { include_private: "true" } : {}),
    }),

  checkExistingDM: (memberIds: number[]) => {
    const params: Record<string, string> = {};
    memberIds.forEach((id, index) => {
      params[`member_ids[${index}]`] = String(id);
    });
    return api.get<{
      exists: boolean;
      channel_id?: number;
      messages?: Message[];
      oldest_message_id?: number;
      has_more_messages?: boolean;
      show_new_messages_demarcation?: boolean;
      last_read_at?: string;
    }>("/api/v1/channels/check_existing_dm", params);
  },

  createDM: (data: { member_ids: number[]; message?: { content: string } }) =>
    api.post<{ success: true; redirect_url: string; channel_id: number }>(
      "/api/v1/channels/create_dm",
      data
    ),

  // `includeBots` (the New DM picker) adds the bots in a channel
  // with the user
  dmMembers: (options?: { includeBots?: boolean }) =>
    api.get<Array<{ id: number; name: string; email?: string; bot?: boolean }>>(
      "/api/v1/channels/dm_members",
      options?.includeBots ? { include_bots: "true" } : undefined
    ),

  directMessages: () =>
    api.get<{ channels: Channel[] }>("/api/v1/channels/direct_messages"),
};
