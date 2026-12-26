import { useNotifications } from "../../contexts/NotificationsContext";
import { useOrganization } from "../../contexts/OrganizationContext";
import { useChannels } from "./useChannels";
import { useInbox } from "./useInbox";
import { useThreadsUnread } from "./useThreadsUnread";

/**
 * The phone bell's number, as Slack's Activity: unread mentions in the
 * organization's channels (the Your Mentions row's number), its threads
 * with unread replies (the Threads row's) and pending invitations to other
 * organizations. Reactions have no read state, so they don't count.
 */
export const useActivityCount = () => {
  const { currentOrganization } = useOrganization();
  const { data: channels = [] } = useChannels();
  const { mentionCounts = {} } = useNotifications();
  const threadsUnread = useThreadsUnread(currentOrganization?.id);
  const { notifications } = useInbox();

  const mentions = channels.reduce(
    (sum, channel) => sum + (mentionCounts[channel.id] || 0),
    0
  );
  const threads = threadsUnread.threads;
  const invitations = notifications.length;
  return {
    mentions,
    threads,
    invitations,
    total: mentions + threads + invitations,
  };
};
