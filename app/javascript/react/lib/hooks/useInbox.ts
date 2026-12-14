import { useQuery } from "@tanstack/react-query";
import { useAuth } from "../../contexts/AuthContext";
import { inboxService } from "../services/inbox";

export const INBOX_QUERY_KEY = ["inbox"] as const;

/**
 * The notification inbox and its unread count, for the bell's badge and the
 * Notifications page. NotificationsContext refetches it on
 * "notifications_changed", sent when an invitation arrives, is answered or
 * rescinded, or the inbox is read in another tab.
 */
export const useInbox = () => {
  const { user } = useAuth();
  const query = useQuery({
    queryKey: INBOX_QUERY_KEY,
    queryFn: inboxService.list,
    enabled: !!user,
    staleTime: 60_000,
  });
  return {
    notifications: query.data?.notifications ?? [],
    unreadCount: query.data?.unread_count ?? 0,
    isLoading: query.isLoading,
    refetch: query.refetch,
  };
};
