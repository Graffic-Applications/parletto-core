import api from '../api';

export type ActivityType = 'all' | 'mentions' | 'reactions';

// A mention of you, or a reaction someone added to your message
export interface ActivityItem {
  kind: 'mention' | 'reaction';
  id: number;
  created_at: string;
  // Reactions only: the emoji, or a custom emoji as ":name:"
  emoji?: string;
  // Who mentioned you (an app's message: id null) or who reacted
  user: {
    id: number | null;
    name: string;
  };
  message: {
    id: number;
    thread_root_id: number | null;
    content: string;
    created_at: string;
    channel: {
      id: number;
      name: string;
      kind: string;
    };
  };
}

export interface ActivityPage {
  items: ActivityItem[];
  has_more: boolean;
  next_before: string | null;
}

export const activityService = {
  list: (type: ActivityType, before?: string) =>
    api.get<ActivityPage>('/api/v1/activity', before ? { type, before } : { type }),
};
