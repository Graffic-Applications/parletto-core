import api from '../api';

export interface DashboardChannel {
  id: number;
  name: string;
  kind: 'public_channel' | 'private_channel' | 'direct_message';
}

export interface DashboardMessage {
  id: number;
  excerpt: string;
  created_at: string;
  user: { id: number; name: string };
}

export interface DashboardUnreadChannel extends DashboardChannel {
  unread_count: number;
}

export interface DashboardMention {
  id: number;
  created_at: string;
  thread_root_id: number;
  channel: DashboardChannel;
  message: DashboardMessage;
}

export interface DashboardThread {
  id: number;
  reply_count: number;
  unread_count: number;
  last_reply_at: string | null;
  channel: DashboardChannel;
  message: DashboardMessage;
}

// The owner's "Get started" checklist (PCORE-245); null when it isn't shown
export interface DashboardGetStarted {
  invite_team: boolean;
  create_channel: boolean;
  organization_icon: boolean;
  send_message: boolean;
  // Where "Send your first message" goes: the owner's first channel
  channel_id: number | null;
}

export interface Dashboard {
  unread_channels: DashboardUnreadChannel[];
  recent_mentions: DashboardMention[];
  recent_threads: DashboardThread[];
  get_started: DashboardGetStarted | null;
}

export const dashboardService = {
  show: () => api.get<Dashboard>('/api/v1/dashboard'),
  dismissGetStarted: () => api.delete<void>('/api/v1/dashboard/get_started'),
};
