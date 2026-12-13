import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNotificationSubscription } from "../../contexts/NotificationsContext";
import { threadsService } from "../services/threads";

// What changes the Threads page: a reply in a thread (thread_reply, or
// own_thread_reply to the sender and to channel members outside the thread),
// or a thread being opened (mark_read answers with thread_unread_counts).
// Also the first connect: a thread opened from a notification's link marks
// it read before the subscription is confirmed, so its thread_unread_counts
// reaches no one (PCORE-582). A reconnect refetches every query already.
export const THREAD_ACTIVITY = new Set([
  "thread_reply",
  "own_thread_reply",
  "thread_unread_counts",
  "connected",
]);

/**
 * Calls onActivity on every cable message that can change the Threads page.
 */
export const useThreadActivity = (onActivity: () => void) => {
  useNotificationSubscription((data) => {
    if (THREAD_ACTIVITY.has(data.type)) onActivity();
  });
};

/**
 * How many of the user's threads in the organization have new replies, for
 * the sidebar's bold Threads item, and how many of those replies mention
 * them, for its badge. Kept current over the cable.
 */
export const useThreadsUnread = (organizationId: number | undefined) => {
  const queryClient = useQueryClient();
  const queryKey = ["threadsUnread", organizationId];
  const { data } = useQuery({
    queryKey,
    queryFn: threadsService.unread,
    enabled: !!organizationId,
  });

  useThreadActivity(() => {
    queryClient.invalidateQueries({ queryKey });
  });

  return {
    threads: data?.unread_threads ?? 0,
    mentions: data?.unread_mentions ?? 0,
  };
};
