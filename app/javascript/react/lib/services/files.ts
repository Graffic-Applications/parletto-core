import api from "../api";

export type SharedFileType = "images" | "video" | "audio" | "documents";

// A file in a message in one of the user's channels or DMs
export interface SharedFile {
  id: number;
  filename: string;
  content_type: string | null;
  byte_size: number;
  url: string | null;
  // The app's own link (/uploads/...), for a download, share or copied link
  download_url: string;
  // When its message was sent
  shared_at: string;
  message_id: number;
  // Set for a file in a thread reply
  thread_root_id: number | null;
  channel: {
    id: number;
    name: string;
    kind: "public_channel" | "private_channel" | "direct_message";
  };
  // id is null for an app's message
  user: { id: number | null; name: string };
}

export interface SharedFilesPage {
  files: SharedFile[];
  has_more: boolean;
  // Cursor for the next (older) page, null on the last page
  next_before: string | null;
}

export interface SharedFilesFilters {
  channelId?: number;
  userId?: number;
  type?: SharedFileType;
}

export const filesService = {
  // Newest first, 50 a page
  list: (filters: SharedFilesFilters, before?: string) => {
    const params: Record<string, string> = {};
    if (filters.channelId) params.channel_id = String(filters.channelId);
    if (filters.userId) params.user_id = String(filters.userId);
    if (filters.type) params.type = filters.type;
    if (before) params.before = before;
    return api.get<SharedFilesPage>("/api/v1/files", params);
  },
};
