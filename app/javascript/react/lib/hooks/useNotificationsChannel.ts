import { useCallback, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useActionCable } from './useActionCable';

export interface UnreadCounts {
  [channelId: string]: number;
}

export interface OrganizationCounts {
  [organizationId: string]: number;
}

export interface MessageNotification {
  id: number;
  content: string;
  user_id: number;
  channel_id: number;
  thread_root_id?: number;
  created_at: string;
  updated_at: string;
  edited?: boolean;
  user?: {
    id: number;
    name: string;
    email: string;
  };
  reply_count?: number;
}

export interface NotificationData {
  type: string;
  channel_id?: number;
  channel_name?: string;
  message_preview?: string;
  sender_name?: string;
  timestamp?: string;
  counts?: UnreadCounts;
  organization_counts?: OrganizationCounts;
  message?: MessageNotification;
  message_id?: number;
  root_message_id?: number;
  replies_count?: number;
  unread_count?: number;
  reactions?: Array<{
    emoji: string;
    users: Array<{ id: number; name: string }>;
  }>;
  [key: string]: unknown;
}

export interface UseNotificationsChannelReturn {
  isConnected: boolean;
  unreadCounts: UnreadCounts;
  organizationCounts: OrganizationCounts;
  markAsRead: (channelId: number) => void;
  subscription: ReturnType<typeof useActionCable> | null;
  onMessage?: (data: NotificationData) => void;
}

export const useNotificationsChannel = (
  userId?: number,
  onMessage?: (data: NotificationData) => void
): UseNotificationsChannelReturn => {
  const queryClient = useQueryClient();
  const [isConnected, setIsConnected] = useState(false);
  const [unreadCounts, setUnreadCounts] = useState<UnreadCounts>({});
  const [organizationCounts, setOrganizationCounts] = useState<OrganizationCounts>({});

  const onMessageRef = useRef(onMessage);
  onMessageRef.current = onMessage;

  const handleReceived = useCallback((data: NotificationData) => {
    if (data.type === 'unread_counts') {
      if (data.counts) {
        setUnreadCounts(data.counts);
      }
      if (data.organization_counts) {
        setOrganizationCounts(data.organization_counts);
      }
    } else if (data.type === 'new_channel') {
      // Invalidate channels and directMessages queries to refresh the sidebar
      // Check if it's a DM based on channel_kind (enum values: 'public_channel', 'private_channel', 'dm')
      if (data.channel_kind === 'dm') {
        queryClient.invalidateQueries({ queryKey: ['directMessages'] });
      } else {
        queryClient.invalidateQueries({ queryKey: ['channels'] });
      }
      // Also call the onMessage callback if provided
      if (onMessageRef.current) {
        onMessageRef.current(data);
      }
    } else if (data.type === 'own_message' || data.type === 'new_message' || data.type === 'mention' || data.type === 'reaction_update' || data.type === 'message_edit' || data.type === 'own_thread_reply' || data.type === 'thread_reply' || data.type === 'thread_unread_counts') {
      // Handle message notifications, reaction updates, message edits, thread replies, and thread unread counts
      if (onMessageRef.current) {
        onMessageRef.current(data);
      }
    } else {
      // Handle other notification types
      console.log('Received notification:', data);
    }
  }, [queryClient]);

  const subscriptionRef = useRef<ReturnType<typeof useActionCable> | null>(null);
  
  const handleConnected = useCallback(() => {
    setIsConnected(true);
    // Dispatch event for backward compatibility during migration
    document.dispatchEvent(
      new CustomEvent('notifications:connected', {
        detail: { subscription: subscriptionRef.current },
      })
    );
  }, []);

  const handleDisconnected = useCallback(() => {
    setIsConnected(false);
  }, []);

  const subscription = useActionCable({
    channel: 'NotificationsChannel',
    onConnected: handleConnected,
    onDisconnected: handleDisconnected,
    onReceived: handleReceived,
  });
  
  subscriptionRef.current = subscription;

  const markAsRead = useCallback(
    (channelId: number) => {
      if (subscription) {
        subscription.perform('mark_as_read', { channel_id: channelId });
      }
    },
    [subscription]
  );

  return {
    isConnected,
    unreadCounts,
    organizationCounts,
    markAsRead,
    subscription,
    onMessage,
  };
};

