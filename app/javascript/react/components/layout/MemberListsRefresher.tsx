import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../../contexts/AuthContext";
import { useRefreshOnForeground } from "../../lib/hooks/useRefreshOnForeground";
import { invalidateMemberLists } from "../../lib/memberLists";

/**
 * A phone back from the background, a tab switched back to or a cable that
 * reconnected missed the pushes that keep the lists of people current
 * (PCORE-652): one refetch of them all, at most every 30 seconds.
 * Renders nothing.
 */
export const MemberListsRefresher: React.FC = () => {
  const queryClient = useQueryClient();
  const { user } = useAuth();

  useRefreshOnForeground(() => invalidateMemberLists(queryClient), {
    enabled: !!user,
  });

  return null;
};
