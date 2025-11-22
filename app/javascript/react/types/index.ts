export interface User {
  id: number;
  name: string;
  email: string;
  description?: string;
  photo_url?: string;
  created_at: string;
  updated_at: string;
}

export interface Organization {
  id: number;
  name: string;
  icon_url?: string;
  created_at: string;
  updated_at: string;
}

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
  members?: Array<{
    id: number;
    name: string;
    email: string;
  }>;
}

export interface Message {
  id: number;
  content: string;
  user_id: number;
  channel_id: number;
  thread_root_id?: number;
  created_at: string;
  updated_at: string;
  user?: User;
  reactions?: Array<{
    emoji: string;
    users: Array<{ id: number; name: string }>;
  }>;
  reply_count?: number;
  thread_unread_count?: number;
  edited?: boolean;
  deleted?: boolean;
  deleted_at?: string;
}
