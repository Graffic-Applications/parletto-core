import React, {
  createContext,
  useContext,
  useState,
  useCallback,
  useEffect,
  useRef,
  ReactNode,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Subscription } from "@rails/actioncable";
import { disconnectConsumer, getConsumer } from "../lib/actioncable";
import { useAuth } from "./AuthContext";
import { confirmSignedOut } from "../lib/utils/signedOut";
import { LinkPreview, NotificationLevel, ThreadReplier } from "../types";
import { messagesService } from "../lib/services/messages";
import { USER_GROUPS_QUERY_KEY } from "../lib/hooks/useMentionAutocomplete";
import { invalidateMemberLists } from "../lib/memberLists";
import { ConnectionProvider } from "./ConnectionContext";

// Types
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
  also_in_channel?: boolean;
  created_at: string;
  updated_at: string;
  edited?: boolean;
  user?: {
    id: number;
    name: string;
    email?: string;
  };
  reply_count?: number;
}

export interface NotificationData {
  type: string;
  organization_id?: number;
  channel_id?: number;
  channel_name?: string;
  channel_description?: string | null;
  channel_kind?: string;
  // Null with preview_hidden: the user turned message previews off
  message_preview?: string | null;
  preview_hidden?: boolean;
  sender_name?: string;
  timestamp?: string;
  counts?: UnreadCounts;
  organization_counts?: OrganizationCounts;
  // Unread messages that mention the user, per channel (DMs left out), and
  // per organization with its DMs' unread added
  mention_counts?: UnreadCounts;
  organization_mention_counts?: OrganizationCounts;
  message?: MessageNotification;
  message_id?: number;
  root_message_id?: number;
  replies_count?: number;
  // A thread's faces after a reply arrives or is deleted
  repliers?: ThreadReplier[];
  unread_count?: number;
  reactions?: Array<{
    emoji: string;
    users: Array<{ id: number; name: string }>;
  }>;
  link_preview?: LinkPreview | null;
  // Only the link of a message unfurl, never the linked message
  message_unfurl_url?: string | null;
  // The recipient's notification level for the channel
  notification_level?: NotificationLevel;
  [key: string]: unknown;
}

export type NotificationHandler = (data: NotificationData) => void;

interface NotificationsContextType {
  isConnected: boolean;
  unreadCounts: UnreadCounts;
  organizationCounts: OrganizationCounts;
  // A channel's sidebar number, as in Slack: plain unreads only make it bold
  mentionCounts: UnreadCounts;
  // The org rail's number: mentions plus DM unreads
  organizationMentionCounts: OrganizationCounts;
  markAsRead: (channelId: number) => void;
  markUnread: (channelId: number, messageId: number) => Promise<void>;
  releaseUnreadHold: (channelId: number) => void;
  // Sets the badges from an unread_counts payload fetched rather than
  // broadcast (the Unreads page's)
  applyUnreadCounts: (data: NotificationData) => void;
  markOrganizationRead: (organizationId: number, channelIds: number[]) => void;
  subscribe: (handler: NotificationHandler) => () => void;
}

const NotificationsContext = createContext<
  NotificationsContextType | undefined
>(undefined);

export const NotificationsProvider: React.FC<{ children: ReactNode }> = ({
  children,
}) => {
  const queryClient = useQueryClient();
  const { user, setUser } = useAuth();
  const userId = user?.id;
  const [isConnected, setIsConnected] = useState(false);
  const [unreadCounts, setUnreadCounts] = useState<UnreadCounts>({});
  const [organizationCounts, setOrganizationCounts] =
    useState<OrganizationCounts>({});
  const [mentionCounts, setMentionCounts] = useState<UnreadCounts>({});
  const [organizationMentionCounts, setOrganizationMentionCounts] =
    useState<OrganizationCounts>({});

  // Store subscribers in a ref to avoid re-renders when subscribers change
  const subscribersRef = useRef<Set<NotificationHandler>>(new Set());
  const subscriptionRef = useRef<Subscription | null>(null);
  const connectedRef = useRef(false);
  // Channels to mark read once the subscription is confirmed
  const pendingReadsRef = useRef<Set<number>>(new Set());
  // Channels marked unread while open: markAsRead leaves them
  // alone until the user leaves the channel, or the read would undo it
  const heldUnreadRef = useRef<Set<number>>(new Set());

  // Subscribe to notifications - returns unsubscribe function
  const subscribe = useCallback((handler: NotificationHandler) => {
    subscribersRef.current.add(handler);
    return () => {
      subscribersRef.current.delete(handler);
    };
  }, []);

  // Notify all subscribers
  const notifySubscribers = useCallback((data: NotificationData) => {
    subscribersRef.current.forEach((handler) => {
      try {
        handler(data);
      } catch (error) {
        console.error("Error in notification handler:", error);
      }
    });
  }, []);

  const applyUnreadCounts = useCallback((data: NotificationData) => {
    if (data.counts) {
      setUnreadCounts(data.counts);
    }
    if (data.organization_counts) {
      setOrganizationCounts(data.organization_counts);
    }
    if (data.mention_counts) {
      setMentionCounts(data.mention_counts);
    }
    if (data.organization_mention_counts) {
      setOrganizationMentionCounts(data.organization_mention_counts);
    }
  }, []);

  // Handle received notifications
  const handleReceived = useCallback(
    (data: NotificationData) => {
      if (data.type === "unread_counts") {
        applyUnreadCounts(data);
      } else if (data.type === "new_channel") {
        // Refresh the sidebar list. Match on the key prefix rather than the
        // current organization: this callback is created once, so a captured
        // organization is stale (often still undefined).
        queryClient.invalidateQueries({
          queryKey: [data.channel_kind === "dm" ? "directMessages" : "channels"],
        });
        // Also notify subscribers
        notifySubscribers(data);
      } else if (data.type === "channel_updated") {
        // A channel was renamed, got a new topic or changed who can post:
        // refresh the sidebar and patch them into an open channel (patched
        // rather than refetched, so its messages aren't reloaded)
        queryClient.invalidateQueries({ queryKey: ["channels"] });
        // Made private: search drops it for everyone outside it
        if (data.channel_kind === "private_channel") {
          queryClient.invalidateQueries({ queryKey: ["messageSearch"] });
          queryClient.invalidateQueries({ queryKey: ["topSearchPlaces"] });
        }
        queryClient.setQueryData<{
          channel: {
            kind?: string;
            can_make_private?: boolean;
            name: string;
            description?: string | null;
            only_owners_can_post?: boolean;
            join_leave_messages_enabled?: boolean;
          };
        }>(["channel", data.channel_id], (current) =>
          current && data.channel_name
            ? {
                ...current,
                channel: {
                  ...current.channel,
                  name: data.channel_name,
                  // A member's lock icon once it is made private
                  ...(data.channel_kind === "private_channel" && {
                    kind: "private_channel",
                    can_make_private: false,
                  }),
                  ...("channel_description" in data && {
                    description: data.channel_description ?? null,
                  }),
                  // Swaps the composer and the owners-only notice
                  ...("only_owners_can_post" in data && {
                    only_owners_can_post: !!data.only_owners_can_post,
                  }),
                  // Channel details' "Show when people join or leave"
                  ...("join_leave_messages_enabled" in data && {
                    join_leave_messages_enabled: !!data.join_leave_messages_enabled,
                  }),
                },
              }
            : current
        );
        notifySubscribers(data);
      } else if (data.type === "channel_converted") {
        // A group DM became a private channel (PCORE-842): the sidebar moves
        // it from Direct messages to Channels, and an open copy refetches in
        // place, as its URL is the same
        queryClient.invalidateQueries({ queryKey: ["channels"] });
        queryClient.invalidateQueries({ queryKey: ["directMessages"] });
        queryClient.invalidateQueries({ queryKey: ["channel", data.channel_id] });
        queryClient.invalidateQueries({ queryKey: ["topSearchPlaces"] });
        notifySubscribers(data);
      } else if (data.type === "conversation_closed") {
        // A DM was closed, or reopened by a message or by opening it, in
        // this tab or another (PCORE-827): the sidebar's DM list follows
        queryClient.invalidateQueries({ queryKey: ["directMessages"] });
        notifySubscribers(data);
      } else if (data.type === "channel_removed") {
        // Someone took the user out of a channel: the sidebar drops it, and
        // an open copy of it closes (ChannelShowPage subscribes)
        queryClient.invalidateQueries({ queryKey: ["channels"] });
        notifySubscribers(data);
      } else if (data.type === "notifications_changed") {
        // The inbox (the bell) changed: an invitation arrived, was answered
        // or rescinded, or the inbox was read in another tab. InboxNotifier
        // toasts a new invitation.
        queryClient.invalidateQueries({ queryKey: ["inbox"] });
        notifySubscribers(data);
      } else if (data.type === "notifications_paused") {
        // Paused or resumed in another tab or on another device, or the
        // notification schedule changed
        const pausedUntil =
          typeof data.paused_until === "string" ? data.paused_until : null;
        const closesAt =
          typeof data.schedule_closes_at === "string"
            ? data.schedule_closes_at
            : null;
        setUser((current) =>
          current
            ? {
                ...current,
                notifications_paused_until: pausedUntil,
                notifications_paused_by_schedule:
                  data.paused_by_schedule === true,
                notification_schedule_closes_at: closesAt,
              }
            : current
        );
      } else if (
        data.type === "own_message" ||
        data.type === "new_message" ||
        data.type === "mention" ||
        data.type === "reaction_update" ||
        data.type === "poll_update" ||
        // A bot's buttons were clicked or changed (MessageButtons)
        data.type === "button_update" ||
        data.type === "pin_update" ||
        data.type === "bookmark_update" ||
        // A member made, saved or deleted one of the channel's documents
        // (ChannelDocsPanel, ChannelDocumentPanel)
        data.type === "document_update" ||
        // A comment thread on a document was made, replied to, resolved,
        // reopened or deleted (ChannelDocumentPanel refetches its comments)
        data.type === "document_comment" ||
        // A comment for this user: on their document or thread, or
        // mentioning them (BrowserNotificationsListener)
        data.type === "document_comment_notification" ||
        data.type === "message_edit" ||
        data.type === "message_delete" ||
        data.type === "link_preview" ||
        data.type === "own_thread_reply" ||
        data.type === "thread_reply" ||
        data.type === "channel_reply" ||
        data.type === "thread_unread_counts" ||
        data.type === "message_reminder" ||
        // A new report, to owners only (ContentReportNotifier)
        data.type === "content_report" ||
        // "Bo joined #General": the open channel appends it, nothing counts it
        data.type === "system_message" ||
        // Someone joined: the Members page refetches
        data.type === "members_changed" ||
        // Joined, left, created, renamed or deleted an organization
        // elsewhere: OrganizationContext refetches the switcher
        data.type === "organizations_changed" ||
        // A channel or thread was read here or on another device: its
        // notifications close (BrowserNotificationsListener)
        data.type === "notifications_read" ||
        // The user's composer draft was saved or removed on another device
        // (useDraftSync)
        data.type === "draft_update"
      ) {
        // Forward to all subscribers
        notifySubscribers(data);
      } else if (data.type === "channel_members_changed") {
        // Someone joined or left a channel: its Members list and "@"
        // suggestions (under the same key) refetch
        queryClient.invalidateQueries({
          queryKey: ["channelMembers", data.channel_id],
        });
        // A bot joined or left: its commands come or go in the "/" list
        queryClient.invalidateQueries({
          queryKey: ["channelCommands", data.channel_id],
        });
        // Forward to all subscribers
        notifySubscribers(data);
      } else if (data.type === "bot_commands_changed") {
        // A bot in the channel changed its slash commands: the composer's
        // "/" list refetches (useSlashCommands)
        queryClient.invalidateQueries({
          queryKey: ["channelCommands", data.channel_id],
        });
        notifySubscribers(data);
      } else if (data.type === "organization_members_changed") {
        // Someone joined or left the organization: every "@" list offers
        // its members, in the channel or not, and the groups count them
        invalidateMemberLists(queryClient);
        notifySubscribers(data);
      } else if (data.type === "user_groups_changed") {
        queryClient.invalidateQueries({ queryKey: USER_GROUPS_QUERY_KEY });
        notifySubscribers(data);
      } else {
        // Handle other notification types
        console.log("Received notification:", data);
      }
    },
    [queryClient, notifySubscribers, setUser, applyUnreadCounts]
  );

  // Mark channel as read. ActionCable drops a perform sent before the socket
  // is open, and a channel opened on page load is often fetched before the
  // cable connects, so hold it until the subscription is confirmed.
  const markAsRead = useCallback((channelId: number) => {
    if (heldUnreadRef.current.has(channelId)) return;
    if (subscriptionRef.current && connectedRef.current) {
      subscriptionRef.current.perform("mark_as_read", {
        channel_id: channelId,
      });
    } else {
      pendingReadsRef.current.add(channelId);
    }
  }, []);

  // "Mark unread" from a message on. A read still queued for
  // the channel is dropped, and later automatic reads are held, so it stays
  // unread while the user is on it. The unread_counts broadcast sets the badge.
  const markUnread = useCallback(
    async (channelId: number, messageId: number) => {
      heldUnreadRef.current.add(channelId);
      pendingReadsRef.current.delete(channelId);
      try {
        await messagesService.markUnread(channelId, messageId);
      } catch (error) {
        heldUnreadRef.current.delete(channelId);
        throw error;
      }
    },
    []
  );

  // Leaving the channel, or marking it read on purpose, ends the hold
  const releaseUnreadHold = useCallback((channelId: number) => {
    heldUnreadRef.current.delete(channelId);
  }, []);

  // Clear an organization's badges once the server has marked it all read.
  // The unread_counts broadcast that follows agrees with this.
  const markOrganizationRead = useCallback(
    (organizationId: number, channelIds: number[]) => {
      channelIds.forEach((id) => heldUnreadRef.current.delete(id));
      const clearChannels = (counts: UnreadCounts) => {
        const next = { ...counts };
        channelIds.forEach((id) => {
          if (next[id]) next[id] = 0;
        });
        return next;
      };
      const clearOrganization = (counts: OrganizationCounts) =>
        counts[organizationId] ? { ...counts, [organizationId]: 0 } : counts;
      setUnreadCounts(clearChannels);
      setMentionCounts(clearChannels);
      setOrganizationCounts(clearOrganization);
      setOrganizationMentionCounts(clearOrganization);
    },
    []
  );

  // Set up single WebSocket subscription for the signed-in user.
  // The server rejects cable connections without a session, and a rejected
  // ActionCable consumer never reconnects. So only connect once a user is
  // known, and drop the consumer when the user changes so the next one
  // connects with the current session cookie.
  useEffect(() => {
    if (!userId) return;

    const consumer = getConsumer();
    let connectedBefore = false;

    const subscription = consumer.subscriptions.create(
      { channel: "NotificationsChannel" },
      {
        connected: () => {
          console.log("WebSocket connected to NotificationsChannel");
          connectedRef.current = true;
          pendingReadsRef.current.forEach((channelId) =>
            subscription.perform("mark_as_read", { channel_id: channelId })
          );
          pendingReadsRef.current.clear();
          setIsConnected(true);
          // Back after a dropped connection (the app was in the background,
          // the network went away): broadcasts sent meanwhile were missed.
          // The channel sends the unread counts again on subscribe; refetch
          // the rest, and let the open channel and thread fetch what they
          // missed.
          // The first connect only says the subscription is live: a channel
          // or thread read before it may have missed a broadcast sent
          // between that read and now (a slow cable server), so it checks.
          if (connectedBefore) {
            void queryClient.invalidateQueries();
            notifySubscribers({ type: "reconnected" });
          } else {
            notifySubscribers({ type: "connected" });
          }
          connectedBefore = true;
          // Dispatch event for backward compatibility during migration
          document.dispatchEvent(
            new CustomEvent("notifications:connected", {
              detail: { subscription },
            })
          );
        },
        disconnected: ({
          willAttemptReconnect,
        }: { willAttemptReconnect?: boolean } = {}) => {
          console.log("WebSocket disconnected from NotificationsChannel");
          connectedRef.current = false;
          setIsConnected(false);
          // The server closed it for good: signed out on another device?
          // An ordinary drop reconnects on its own.
          if (willAttemptReconnect === false) void confirmSignedOut(userId);
        },
        rejected: () => {
          console.log("WebSocket connection rejected for NotificationsChannel");
        },
        received: (data: unknown) => {
          handleReceived(data as NotificationData);
        },
      }
    );

    subscriptionRef.current = subscription;

    return () => {
      if (subscription) {
        subscription.unsubscribe();
      }
      subscriptionRef.current = null;
      connectedRef.current = false;
      pendingReadsRef.current.clear();
      setIsConnected(false);
      disconnectConsumer();
    };
  }, [handleReceived, notifySubscribers, queryClient, userId]);

  return (
    <NotificationsContext.Provider
      value={{
        isConnected,
        unreadCounts,
        organizationCounts,
        mentionCounts,
        organizationMentionCounts,
        markAsRead,
        markUnread,
        releaseUnreadHold,
        applyUnreadCounts,
        markOrganizationRead,
        subscribe,
      }}
    >
      <ConnectionProvider signedIn={!!userId} isConnected={isConnected}>
        {children}
      </ConnectionProvider>
    </NotificationsContext.Provider>
  );
};

// Hook to access notification context
export const useNotifications = (): NotificationsContextType => {
  const context = useContext(NotificationsContext);
  if (context === undefined) {
    throw new Error(
      "useNotifications must be used within a NotificationsProvider"
    );
  }
  return context;
};

// Hook to subscribe to notifications with automatic cleanup
export const useNotificationSubscription = (
  handler: NotificationHandler
): void => {
  const { subscribe } = useNotifications();
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  useEffect(() => {
    const stableHandler = (data: NotificationData) => {
      handlerRef.current(data);
    };
    return subscribe(stableHandler);
  }, [subscribe]);
};
