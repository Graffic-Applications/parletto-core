import { InvalidateOptions, QueryClient } from "@tanstack/react-query";
import { USER_GROUPS_QUERY_KEY } from "./hooks/useMentionAutocomplete";

/**
 * Refetches the open lists of people: the "@" suggestions (under
 * ["channelMembers", channelId] or ["mentionMembers"]), the Members and Add
 * people dialogs, and the user groups. Lists nobody shows are only marked
 * stale and refetch when they next open (PCORE-652).
 */
export const invalidateMemberLists = (
  queryClient: QueryClient,
  options?: InvalidateOptions
) => {
  queryClient.invalidateQueries({ queryKey: ["channelMembers"] }, options);
  queryClient.invalidateQueries({ queryKey: ["mentionMembers"] }, options);
  queryClient.invalidateQueries({ queryKey: USER_GROUPS_QUERY_KEY }, options);
};
