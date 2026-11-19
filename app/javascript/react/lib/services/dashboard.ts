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

// The owner's "Get started" checklist; null when it isn't shown
export interface DashboardGetStarted {
  // Someone else has joined the organization
  invite_team: boolean;
  // Invitations not accepted yet and not expired
  pending_invitations: number;
  // Null when not in the list: the server has had SMTP all along
  set_up_email: boolean | null;
  create_channel: boolean;
  send_message: boolean;
  // A push subscription on any of the owner's devices; the card ticks
  // the step from this browser's own subscription instead
  notifications: boolean;
  organization_icon: boolean;
  // Where "Send your first message" goes: the owner's first channel
  channel_id: number | null;
}

// The owner's welcome note; null when off. unseen shows the card
// unasked, to people who joined after it was turned on and haven't dismissed it.
export interface DashboardWelcomeMessage {
  text: string;
  unseen: boolean;
}

export interface Dashboard {
  unread_channels: DashboardUnreadChannel[];
  recent_mentions: DashboardMention[];
  recent_threads: DashboardThread[];
  get_started: DashboardGetStarted | null;
  welcome_message: DashboardWelcomeMessage | null;
}

export const dashboardService = {
  show: () => api.get<Dashboard>('/api/v1/dashboard'),
  dismissGetStarted: () => api.delete<void>('/api/v1/dashboard/get_started'),
  dismissWelcomeMessage: () => api.delete<void>('/api/v1/dashboard/welcome_message'),
};
