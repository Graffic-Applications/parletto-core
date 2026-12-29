import api from "../api";
import { ChannelDocument, ChannelDocumentRevision } from "../../types";

const documentsPath = (channelId: number) =>
  `/api/v1/channels/${channelId}/documents`;

export const channelDocumentsService = {
  // Oldest first, without bodies
  list: (channelId: number) =>
    api.get<{ success: true; documents: ChannelDocument[] }>(
      documentsPath(channelId)
    ),

  create: (channelId: number, title: string) =>
    api.post<{ success: true; document: ChannelDocument }>(
      documentsPath(channelId),
      { title }
    ),

  get: (channelId: number, id: number) =>
    api.get<{ success: true; document: ChannelDocument }>(
      `${documentsPath(channelId)}/${id}`
    ),

  // A 409 means someone saved a newer version; its data.document is that one
  save: (
    channelId: number,
    id: number,
    changes: { title: string; body: string },
    version: number
  ) =>
    api.put<{ success: true; document: ChannelDocument }>(
      `${documentsPath(channelId)}/${id}`,
      { ...changes, version }
    ),

  delete: (channelId: number, id: number) =>
    api.delete<{ success: true }>(`${documentsPath(channelId)}/${id}`),

  // Newest first; before is the oldest version already listed
  revisions: (channelId: number, id: number, before?: number) =>
    api.get<{
      success: true;
      revisions: ChannelDocumentRevision[];
      has_more: boolean;
    }>(
      `${documentsPath(channelId)}/${id}/revisions`,
      before ? { before } : undefined
    ),

  revision: (channelId: number, id: number, revisionId: number) =>
    api.get<{ success: true; revision: ChannelDocumentRevision }>(
      `${documentsPath(channelId)}/${id}/revisions/${revisionId}`
    ),
};
