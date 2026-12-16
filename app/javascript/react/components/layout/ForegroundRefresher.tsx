import { QueryClient, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../../contexts/AuthContext";
import { useRefreshOnForeground } from "../../lib/hooks/useRefreshOnForeground";
import { INBOX_QUERY_KEY } from "../../lib/hooks/useInbox";
import { invalidateMemberLists } from "../../lib/memberLists";

/**
 * Refetches the lists pushes keep current: the sidebar's channels and DMs,
 * the inbox and the lists of people. A fetch already running (a reconnect
 * has just invalidated everything) is kept rather than sent again.
 */
export const refreshPushedLists = (queryClient: QueryClient) => {
  const options = { cancelRefetch: false };
  queryClient.invalidateQueries({ queryKey: ["channels"] }, options);
  queryClient.invalidateQueries({ queryKey: ["directMessages"] }, options);
  queryClient.invalidateQueries({ queryKey: INBOX_QUERY_KEY }, options);
  invalidateMemberLists(queryClient, options);
};

/**
 * A phone back from the background, a tab switched back to or a cable that
 * reconnected missed the pushes that keep these lists current (PCORE-652,
 * PCORE-655): one refetch of them all, at most every 30 seconds.
 * Renders nothing.
 */
export const ForegroundRefresher: React.FC = () => {
  const queryClient = useQueryClient();
  const { user } = useAuth();

  useRefreshOnForeground(() => refreshPushedLists(queryClient), {
    enabled: !!user,
  });

  return null;
};
