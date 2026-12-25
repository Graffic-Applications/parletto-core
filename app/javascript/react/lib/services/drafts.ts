import api from "../api";

/** A composer draft on the server (Api::V1::DraftsController) */
export interface ServerDraft {
  organization_id: number;
  channel_id: number;
  /** The thread's root message, null for the channel's composer */
  parent_message_id: number | null;
  /** null in a draft_update push: the draft was removed */
  body: string | null;
  updated_at: string;
}

interface DraftTarget {
  channelId: number;
  parentMessageId: number | null;
}

const query = ({ channelId, parentMessageId }: DraftTarget) =>
  `channel_id=${channelId}` +
  (parentMessageId ? `&parent_message_id=${parentMessageId}` : "");

export const draftsService = {
  list: () =>
    api.get<{ success: true; drafts: ServerDraft[] }>("/api/v1/drafts"),

  // keepalive: a save flushed as the page goes away still gets there
  save: ({ channelId, parentMessageId }: DraftTarget, body: string) =>
    api.put<{ success: true; draft: ServerDraft | null }>(
      "/api/v1/drafts",
      { channel_id: channelId, parent_message_id: parentMessageId, body },
      { keepalive: true }
    ),

  discard: (target: DraftTarget) =>
    api.delete<{ success: true; removed_at?: string }>(
      `/api/v1/drafts?${query(target)}`,
      { keepalive: true }
    ),
};
