import { QueryClient, QueryKey, useQueryClient } from "@tanstack/react-query";
import { reopenIfClosed } from "../../lib/actioncable";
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
 * A pull to refresh on a phone screen: what coming back to the app refetches,
 * and the screen's own lists, and the cable reconnected now if it is down.
 * Settles when the screen's own lists are back (or failed), for the spinner.
 */
export const refreshScreen = async (
  queryClient: QueryClient,
  queryKeys: QueryKey[] = []
): Promise<void> => {
  reopenIfClosed();
  refreshPushedLists(queryClient);
  await Promise.allSettled(
    queryKeys.map((queryKey) =>
      queryClient.invalidateQueries({ queryKey }, { cancelRefetch: false })
    )
  );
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
