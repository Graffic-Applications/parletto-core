/**
 * Closes the notifications about messages the user has read, however they
 * got to them (PCORE-617): the server's "notifications_read" broadcast
 * (NotificationDismissal) reaches every open tab and app of theirs when a
 * channel, a thread or a whole organization is read, and each closes what it
 * can see: the notifications this page showed, the Web Push ones the service
 * worker showed, and inside the iOS or Android app the delivered native ones.
 *
 * A notification is matched by its message link (WebPushJob#url_for,
 * messagePath), which every kind carries. Android's native notifications
 * may only have their tag ("channel-<id>", "thread-<root>"), which still
 * says the channel or thread.
 */
import { BrowserNotifications } from "./browserNotifications";
import {
  DeliveredNativeNotification,
  deliveredNativeNotifications,
  removeNativeNotifications,
} from "./nativePush";

export interface NotificationsRead {
  organization_id?: number;
  // A channel read without root_message_id, a thread read with both,
  // "Mark all read" in an organization with neither
  channel_id?: number;
  root_message_id?: number;
  // The newest message when it was read: a notification for a later one
  // stays
  up_to_message_id?: number;
}

/** What a notification is about, as far as it says */
export interface NotificationTarget {
  organizationId?: number;
  channelId?: number;
  rootMessageId?: number;
  messageId?: number;
}

const LINK_PATTERN =
  /^\/organizations\/(\d+)\/channels\/(\d+)(?:\/threads\/(\d+))?\/?$/;

/** The target of a message link, absolute or a path; null for any other */
export const targetFromUrl = (url: unknown): NotificationTarget | null => {
  if (typeof url !== "string" || !url) return null;
  let parsed: URL;
  try {
    parsed = new URL(url, window.location.origin);
  } catch {
    return null;
  }
  if (parsed.origin !== window.location.origin) return null;
  const match = parsed.pathname.match(LINK_PATTERN);
  if (!match) return null;
  const messageId = Number(parsed.searchParams.get("message"));
  return {
    organizationId: Number(match[1]),
    channelId: Number(match[2]),
    rootMessageId: match[3] ? Number(match[3]) : undefined,
    messageId: Number.isInteger(messageId) && messageId > 0 ? messageId : undefined,
  };
};

/** The target of a tag: a channel's or a thread's; a mention's says too little */
export const targetFromTag = (tag: unknown): NotificationTarget | null => {
  if (typeof tag !== "string") return null;
  const channel = tag.match(/^channel-(\d+)$/);
  if (channel) return { channelId: Number(channel[1]) };
  const thread = tag.match(/^thread-(\d+)$/);
  if (thread) return { rootMessageId: Number(thread[1]) };
  return null;
};

/**
 * Whether reading +read+ read what +target+ is about. Anything it doesn't
 * know for sure stays: a notification without a link or tag, one from
 * another organization, one for a message after the read.
 */
export const isRead = (
  target: NotificationTarget | null,
  read: NotificationsRead
): boolean => {
  if (!target) return false;
  if (
    target.messageId !== undefined &&
    (read.up_to_message_id === undefined ||
      target.messageId > read.up_to_message_id)
  ) {
    return false;
  }
  if (
    target.organizationId !== undefined &&
    target.organizationId !== read.organization_id
  ) {
    return false;
  }

  if (read.root_message_id !== undefined) {
    return target.rootMessageId === read.root_message_id;
  }
  if (read.channel_id !== undefined) {
    // A channel's read point isn't its threads'
    return (
      target.channelId === read.channel_id &&
      target.rootMessageId === undefined
    );
  }
  // The whole organization: only those known to be in it
  return target.organizationId !== undefined;
};

const notificationTarget = (notification: Notification) =>
  targetFromUrl((notification.data as { url?: unknown } | null)?.url) ??
  targetFromTag(notification.tag);

const nativeTarget = (notification: DeliveredNativeNotification) =>
  targetFromUrl(notification.data?.url) ??
  targetFromTag(notification.tag ?? notification.data?.tag);

const closeWorkerNotifications = async (read: NotificationsRead) => {
  if (!("serviceWorker" in navigator)) return;
  const registration = await navigator.serviceWorker.getRegistration();
  if (!registration?.getNotifications) return;
  const shown = await registration.getNotifications();
  shown
    .filter((notification) => isRead(notificationTarget(notification), read))
    .forEach((notification) => notification.close());
};

const closeNativeNotifications = async (read: NotificationsRead) => {
  const delivered = await deliveredNativeNotifications();
  const matching = delivered.filter((notification) =>
    isRead(nativeTarget(notification), read)
  );
  if (matching.length > 0) await removeNativeNotifications(matching);
};

/** Closes every notification this device shows about what was read */
export const dismissReadNotifications = async (
  read: NotificationsRead
): Promise<void> => {
  BrowserNotifications.openNotifications()
    .filter((notification) => isRead(notificationTarget(notification), read))
    .forEach((notification) => notification.close());

  const results = await Promise.allSettled([
    closeWorkerNotifications(read),
    closeNativeNotifications(read),
  ]);
  results.forEach((result) => {
    if (result.status === "rejected") {
      console.error("Failed to close read notifications:", result.reason);
    }
  });
};
