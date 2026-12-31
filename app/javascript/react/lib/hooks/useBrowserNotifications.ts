import React, { useCallback, useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { BrowserNotifications } from "../utils/browserNotifications";
import { playNotificationSound } from "../utils/notificationSound";
import { inNativeShell } from "../utils/nativeShell";
import { messagePath } from "../utils/messageLinks";
import {
  dismissReadNotifications,
  NotificationsRead,
} from "../utils/notificationDismissal";
import {
  NotificationData,
  useNotificationSubscription,
} from "../../contexts/NotificationsContext";
import { useThreadPanel } from "../../contexts/ThreadPanelContext";
import { useOptionalAuth } from "./useOptionalAuth";

/**
 * The tag of a mention's notification. The Web Push for the same message
 * uses it too (WebPushJob#payload_for), so on a hidden tab with push on the
 * OS shows one, not both: the tab can't tell whether a push is coming, since
 * another device in the foreground holds it back. Outside a DM a mention
 * keeps its own notification, which a later post in the channel or reply in
 * the thread doesn't replace; in a DM, where every message notifies, it
 * takes the conversation's +fallback+ tag like the rest.
 */
const mentionTag = (data: NotificationData, fallback: string): string =>
  data.channel_kind !== "dm" && data.message_id
    ? `mention-${data.message_id}`
    : fallback;

/**
 * The body for someone who turned off "Include a preview of the message in
 * each notification" (preview_hidden, PCORE-976): who wrote and where, as
 * their push says it (NotificationPreview.hidden_body). The server sent no
 * text to show.
 */
const hiddenPreviewBody = (data: NotificationData, reply = false): string => {
  const text = `New ${reply ? "reply" : "message"} from ${
    data.sender_name || "Someone"
  }`;
  return data.channel_kind === "dm"
    ? text
    : `${text} in #${data.channel_name || "Channel"}`;
};

/**
 * What a click opens: the message link, with its organization, as the Web
 * Push for the message has it (WebPushJob#url_for). The notification may be
 * for another organization than the page's, and a bare /channels/:id would
 * open in the page's (PCORE-603).
 */
const clickData = (data: NotificationData, rootMessageId?: number) =>
  data.organization_id && data.channel_id && data.message_id
    ? {
        url: messagePath(
          data.organization_id,
          data.channel_id,
          data.message_id,
          rootMessageId
        ),
      }
    : { channelId: data.channel_id, rootMessageId };

/**
 * Hook to handle browser notifications for WebSocket notifications.
 * Shows notifications when:
 * - User is not viewing the channel/thread
 * - Page is not in focus
 * - Browser notifications are enabled
 * and plays the notification sound for the same messages (PCORE-846).
 */
export const useBrowserNotifications = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const currentChannelIdRef = useRef<number | null>(null);
  const { openThreadId, channelId: contextChannelId } = useThreadPanel();
  // "Play a sound for notifications", on unless turned off. A ref, so
  // changing it doesn't resubscribe the handler.
  const user = useOptionalAuth()?.user;
  const soundOnRef = useRef(true);
  soundOnRef.current = user?.notification_sound !== false;

  // Update current channel ID from URL
  useEffect(() => {
    const match = location.pathname.match(/\/channels\/(\d+)/);
    currentChannelIdRef.current = match ? parseInt(match[1], 10) : null;
  }, [location.pathname]);

  // Check if user is viewing the channel/thread
  const isViewingChannelOrThread = useCallback(
    (data: NotificationData, rootMessageId?: number): boolean => {
      if (!data.channel_id) return false;

      const isViewingChannel =
        currentChannelIdRef.current?.toString() === data.channel_id.toString();

      if (!isViewingChannel) return false;

      // Check if viewing a thread via URL
      const threadMatch = location.pathname.match(
        /\/channels\/\d+\/threads\/(\d+)/
      );
      const urlThreadId = threadMatch ? parseInt(threadMatch[1], 10) : null;

      // If it's a thread notification, also check if thread panel is open or URL matches
      if (rootMessageId) {
        // Check if thread is open via context (portal) or URL
        const isThreadOpen =
          (openThreadId === rootMessageId &&
            contextChannelId?.toString() === data.channel_id.toString()) ||
          urlThreadId === rootMessageId;
        return isThreadOpen;
      }

      return true;
    },
    [openThreadId, contextChannelId, location.pathname]
  );

  // Check if page is in focus
  const isPageInFocus = useCallback((): boolean => {
    return document.visibilityState === "visible";
  }, []);

  // Check if browser notifications are enabled
  const areBrowserNotificationsEnabled = useCallback((): boolean => {
    return "Notification" in window && Notification.permission === "granted";
  }, []);

  // The sound, for a message that notifies: not while notifications are
  // paused, nor for the channel or thread in view in a visible tab, nor in
  // the phone apps, whose native push plays the system sound. Unlike the
  // popup it needs no permission, and a visible tab on another channel
  // plays it too (as Slack does).
  const playSound = useCallback(
    (data: NotificationData, rootMessageId?: number) => {
      if (!soundOnRef.current) return;
      if (inNativeShell()) return;
      if (BrowserNotifications.isPaused()) return;
      if (isPageInFocus() && isViewingChannelOrThread(data, rootMessageId))
        return;
      playNotificationSound();
    },
    [isPageInFocus, isViewingChannelOrThread]
  );

  // Show browser notification for new message
  const showNewMessageNotification = useCallback(
    (data: NotificationData) => {
      // "Only mentions": plain messages count as unread but
      // don't pop up. Mentions come as type "mention" and still do.
      // "Nothing": neither does. A muted channel's plain messages
      // aren't sent at all.
      if (
        data.notification_level === "mentions" ||
        data.notification_level === "nothing" ||
        data.notification_level === "muted"
      )
        return;
      playSound(data);
      if (!areBrowserNotificationsEnabled()) return;
      if (isViewingChannelOrThread(data)) return;
      if (isPageInFocus()) return;

      const isDM = data.channel_kind === "dm";
      const title = isDM
        ? data.sender_name || "New message"
        : `New message in ${data.channel_name || "Channel"}`;
      const body = data.preview_hidden
        ? hiddenPreviewBody(data)
        : `${data.sender_name || "Someone"}: ${data.message_preview || ""}`;

      BrowserNotifications.showNotification(title, {
        body: body,
        tag: `channel-${data.channel_id}`, // Replace notifications for same channel
        data: clickData(data),
      });
    },
    [
      areBrowserNotificationsEnabled,
      isViewingChannelOrThread,
      isPageInFocus,
      playSound,
    ]
  );

  // Show browser notification for mention
  const showMentionNotification = useCallback(
    (data: NotificationData) => {
      // Mentions pop up even in a muted channel, but not on "Nothing"
      if (data.notification_level === "nothing") return;
      playSound(data);
      if (!areBrowserNotificationsEnabled()) return;
      if (isViewingChannelOrThread(data)) return;
      if (isPageInFocus()) return;

      const title = `${data.sender_name || "Someone"} mentioned you in ${
        data.channel_name || "Channel"
      }`;
      const body = data.preview_hidden
        ? hiddenPreviewBody(data)
        : data.message_preview || "";

      BrowserNotifications.showNotification(title, {
        body: body,
        tag: mentionTag(data, `channel-${data.channel_id}`),
        data: clickData(data),
      });
    },
    [
      areBrowserNotificationsEnabled,
      isViewingChannelOrThread,
      isPageInFocus,
      playSound,
    ]
  );

  // Show browser notification for thread reply. A muted thread's replies
  // come as own_thread_reply, unless they mention the user.
  const showThreadReplyNotification = useCallback(
    (data: NotificationData) => {
      playSound(data, data.root_message_id);
      if (!areBrowserNotificationsEnabled()) return;
      if (isViewingChannelOrThread(data, data.root_message_id)) return;
      if (isPageInFocus()) return;

      const threadTag = `thread-${data.root_message_id}`;
      const tag = data.is_mention ? mentionTag(data, threadTag) : threadTag;
      const isOwnMention = tag !== threadTag;
      const title = isOwnMention
        ? `${data.sender_name || "Someone"} mentioned you in ${
            data.channel_name || "Channel"
          }`
        : `New comment on thread in ${data.channel_name || "Channel"}`;
      const body = data.preview_hidden
        ? hiddenPreviewBody(data, true)
        : isOwnMention
        ? data.message_preview || ""
        : `${data.sender_name || "Someone"}: ${data.message_preview || ""}`;

      BrowserNotifications.showNotification(title, {
        body: body,
        tag, // Replace notifications for same thread, unless a mention
        data: clickData(data, data.root_message_id),
      });
    },
    [
      areBrowserNotificationsEnabled,
      isViewingChannelOrThread,
      isPageInFocus,
      playSound,
    ]
  );

  // A comment on a document of theirs, in a thread they wrote in, or
  // mentioning them: a browser notification while the page is hidden
  // (tagged by the thread, like its push, DocumentCommentPushJob), else a
  // toast with Open, unless that document is open already
  const showDocumentCommentNotification = useCallback(
    (data: NotificationData) => {
      const url = `/organizations/${data.organization_id}/channels/${data.channel_id}?tab=docs&doc=${data.document_id}&comment=${data.thread_id}`;
      const sender = data.sender_name || "Someone";
      const documentTitle = (data.document_title as string) || "a document";
      const title = data.is_mention
        ? `${sender} mentioned you in ${documentTitle}`
        : `${sender} commented on ${documentTitle}`;
      const preview = (data.preview as string) || "";

      if (!isPageInFocus()) {
        if (!areBrowserNotificationsEnabled()) return;
        BrowserNotifications.showNotification(title, {
          // Previews off: no comment text came (DocumentCommentNotifier)
          body: data.preview_hidden
            ? `New comment from ${sender} on ${documentTitle}`
            : preview,
          tag: `document-comment-${data.thread_id}`,
          data: { url },
        });
        return;
      }

      const params = new URLSearchParams(location.search);
      const viewingDocument =
        currentChannelIdRef.current === data.channel_id &&
        params.get("doc") === String(data.document_id);
      if (viewingDocument) return;
      toast(title, {
        id: `document-comment-${data.thread_id}`,
        description: preview || undefined,
        action: { label: "Open", onClick: () => navigate(url) },
      });
    },
    [areBrowserNotificationsEnabled, isPageInFocus, location.search, navigate]
  );

  // Handle browser notifications based on notification type
  const handleBrowserNotification = useCallback(
    (data: NotificationData) => {
      if (data.type === "mention") {
        showMentionNotification(data);
      } else if (data.type === "thread_reply") {
        showThreadReplyNotification(data);
      } else if (data.type === "new_message") {
        // Not own_message, own_thread_reply or channel_reply: the user's
        // own post or reply never notifies them, on another tab or device,
        // or for one sent later (PCORE-852)
        showNewMessageNotification(data);
      } else if (data.type === "document_comment_notification") {
        showDocumentCommentNotification(data);
      } else if (data.type === "notifications_read") {
        // A channel or thread was read, by any route, here or on another
        // device: its notifications on this one close (PCORE-617)
        void dismissReadNotifications(data as NotificationsRead);
      }
      // Note: message_edit, message_delete, reaction_update don't show browser notifications
    },
    [
      showMentionNotification,
      showThreadReplyNotification,
      showNewMessageNotification,
      showDocumentCommentNotification,
    ]
  );

  return {
    handleBrowserNotification,
  };
};

/**
 * useBrowserNotifications for the whole app, inside the router and the
 * providers: subscribed once, so every page shows them (the sidebar on a
 * phone, Unreads, People, Settings), not only an open channel.
 */
export const BrowserNotificationsListener: React.FC = () => {
  const { handleBrowserNotification } = useBrowserNotifications();
  useNotificationSubscription(handleBrowserNotification);
  return null;
};
