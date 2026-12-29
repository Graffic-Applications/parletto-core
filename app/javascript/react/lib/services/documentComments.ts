import api from "../api";
import { DocumentCommentThread } from "../../types";

const commentsPath = (channelId: number, documentId: number) =>
  `/api/v1/channels/${channelId}/documents/${documentId}/comments`;

// The comment threads on a channel document (Api::V1::DocumentCommentsController)
export const documentCommentsService = {
  // Newest first; resolved ones only when asked for
  list: (channelId: number, documentId: number, resolved: boolean) =>
    api.get<{ success: true; threads: DocumentCommentThread[] }>(
      commentsPath(channelId, documentId),
      resolved ? { resolved: true } : undefined
    ),

  create: (
    channelId: number,
    documentId: number,
    anchor: { quoted_text: string; start_offset: number; end_offset: number },
    body: string
  ) =>
    api.post<{ success: true; thread: DocumentCommentThread }>(
      commentsPath(channelId, documentId),
      { ...anchor, body }
    ),

  reply: (channelId: number, documentId: number, threadId: number, body: string) =>
    api.post<{ success: true; thread: DocumentCommentThread }>(
      `${commentsPath(channelId, documentId)}/${threadId}/replies`,
      { body }
    ),

  setResolved: (
    channelId: number,
    documentId: number,
    threadId: number,
    resolved: boolean
  ) =>
    api.patch<{ success: true; thread: DocumentCommentThread }>(
      `${commentsPath(channelId, documentId)}/${threadId}`,
      { resolved }
    ),

  deleteComment: (
    channelId: number,
    documentId: number,
    threadId: number,
    commentId: number
  ) =>
    api.delete<{ success: true; thread_deleted: boolean }>(
      `${commentsPath(channelId, documentId)}/${threadId}/comments/${commentId}`
    ),
};
