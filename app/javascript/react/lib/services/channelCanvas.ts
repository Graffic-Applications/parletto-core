import api from "../api";
import { ChannelCanvas, ChannelCanvasRevision } from "../../types";

export const channelCanvasService = {
  get: (channelId: number) =>
    api.get<{ success: true; canvas: ChannelCanvas }>(
      `/api/v1/channels/${channelId}/canvas`
    ),

  // A 409 means someone saved a newer version; its data.canvas is that one
  save: (channelId: number, body: string, version: number) =>
    api.put<{ success: true; canvas: ChannelCanvas }>(
      `/api/v1/channels/${channelId}/canvas`,
      { body, version }
    ),

  // Newest first; before is the oldest version already listed
  revisions: (channelId: number, before?: number) =>
    api.get<{
      success: true;
      revisions: ChannelCanvasRevision[];
      has_more: boolean;
    }>(
      `/api/v1/channels/${channelId}/canvas/revisions`,
      before ? { before } : undefined
    ),

  revision: (channelId: number, id: number) =>
    api.get<{ success: true; revision: ChannelCanvasRevision }>(
      `/api/v1/channels/${channelId}/canvas/revisions/${id}`
    ),
};
