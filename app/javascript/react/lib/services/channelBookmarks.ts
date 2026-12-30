import api from "../api";
import { ChannelBookmark } from "../../types";

type BookmarkFields = { title: string; url: string };

export const channelBookmarksService = {
  // In bar order
  list: (channelId: number) =>
    api.get<{ success: true; bookmarks: ChannelBookmark[] }>(
      `/api/v1/channels/${channelId}/bookmarks`
    ),

  create: (channelId: number, fields: BookmarkFields) =>
    api.post<{ success: true; bookmark: ChannelBookmark }>(
      `/api/v1/channels/${channelId}/bookmarks`,
      fields
    ),

  update: (channelId: number, id: number, fields: BookmarkFields) =>
    api.patch<{ success: true; bookmark: ChannelBookmark }>(
      `/api/v1/channels/${channelId}/bookmarks/${id}`,
      fields
    ),

  // To index in bar order, 0 being first
  move: (channelId: number, id: number, position: number) =>
    api.patch<{ success: true; bookmark: ChannelBookmark }>(
      `/api/v1/channels/${channelId}/bookmarks/${id}`,
      { position }
    ),

  remove: (channelId: number, id: number) =>
    api.delete<{ success: true }>(
      `/api/v1/channels/${channelId}/bookmarks/${id}`
    ),
};
