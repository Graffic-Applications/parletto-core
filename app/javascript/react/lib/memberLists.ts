import { QueryClient } from "@tanstack/react-query";
import { USER_GROUPS_QUERY_KEY } from "./hooks/useMentionAutocomplete";

/**
 * Refetches the open lists of people: the "@" suggestions (under
 * ["channelMembers", channelId] or ["mentionMembers"]), the Members and Add
 * people dialogs, and the user groups. Lists nobody shows are only marked
 * stale and refetch when they next open (PCORE-652).
 */
export const invalidateMemberLists = (queryClient: QueryClient) => {
  queryClient.invalidateQueries({ queryKey: ["channelMembers"] });
  queryClient.invalidateQueries({ queryKey: ["mentionMembers"] });
  queryClient.invalidateQueries({ queryKey: USER_GROUPS_QUERY_KEY });
};
