// Mentions of the viewer: @their name, @channel, @here and the user groups
// they belong to get Slack's highlighted chip (mention--me); mentions of
// other people stay plain (PCORE-916). The server marks the keywords
// (data-mention-keyword) and group handles (data-mention-group) on
// span.mention; a person's chip carries only "@Name", matched exactly as
// MentionParserService resolves it.
import { useContext, useEffect, useMemo, useState } from "react";
import { QueryClientContext, QueryObserver } from "@tanstack/react-query";
import {
  fetchMentionList,
  MENTION_LIST_MAX_AGE_MS,
  USER_GROUPS_QUERY_KEY,
  USER_GROUPS_URL,
} from "../hooks/useMentionAutocomplete";

export const OWN_MENTION_CLASS = "mention--me";

export interface OwnMentionTargets {
  name?: string | null;
  /** Handles of the viewer's user groups, lowercase */
  groups?: readonly string[];
}

interface UserGroupsJson {
  user_groups?: { handle: string; member_ids?: number[] }[];
}

const NO_GROUPS: string[] = [];

const isOwn = (span: Element, { name, groups }: OwnMentionTargets) => {
  if (span.hasAttribute("data-mention-keyword")) return true;
  const group = span.getAttribute("data-mention-group");
  if (group) return !!groups?.includes(group.toLowerCase());
  const text = span.textContent?.trim() ?? "";
  return !!name && text.startsWith("@") && text.slice(1).trim() === name;
};

/**
 * Message HTML with the viewer's mention chips given mention--me. Returns
 * the HTML unchanged when there is none.
 */
export const markOwnMentions = (
  html: string,
  targets: OwnMentionTargets
): string => {
  if (!html || !html.includes("mention")) return html;
  const template = document.createElement("template");
  template.innerHTML = html;
  let marked = false;
  template.content.querySelectorAll("span.mention").forEach((span) => {
    if (span.classList.contains(OWN_MENTION_CLASS) || !isOwn(span, targets)) {
      return;
    }
    span.classList.add(OWN_MENTION_CLASS);
    marked = true;
  });
  return marked ? template.innerHTML : html;
};

/** Whether the HTML has a user group chip, so the groups are needed */
export const hasGroupMention = (html: string | null | undefined) =>
  !!html?.includes("data-mention-group");

const ownGroupHandles = (data: UserGroupsJson | undefined, userId?: number) =>
  userId !== undefined && Array.isArray(data?.user_groups)
    ? data.user_groups
        .filter((group) => group.member_ids?.includes(userId))
        .map((group) => group.handle.toLowerCase())
    : NO_GROUPS;

/**
 * The viewer's user group handles, from the composer's ["userGroups"] list
 * (a user_groups_changed push refetches it). Only read for a message with a
 * group chip, and only under a QueryClientProvider.
 */
export const useOwnMentionGroups = (
  userId: number | undefined,
  needed: boolean
): string[] => {
  const queryClient = useContext(QueryClientContext);
  const wanted = !!queryClient && userId !== undefined && needed;
  const [data, setData] = useState<UserGroupsJson | undefined>(undefined);

  useEffect(() => {
    if (!queryClient || !wanted) return;
    const observer = new QueryObserver<UserGroupsJson>(queryClient, {
      queryKey: USER_GROUPS_QUERY_KEY,
      queryFn: () => fetchMentionList<UserGroupsJson>(USER_GROUPS_URL),
      staleTime: MENTION_LIST_MAX_AGE_MS,
    });
    setData(observer.getCurrentResult().data);
    return observer.subscribe((result) => setData(result.data));
  }, [queryClient, wanted]);

  return useMemo(() => ownGroupHandles(data, userId), [data, userId]);
};
