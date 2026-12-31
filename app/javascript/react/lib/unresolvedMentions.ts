import { useSyncExternalStore } from "react";

/**
 * Someone a sent message's mention chip names who isn't in the channel
 * and wasn't added to it, so isn't notified: the server's
 * unresolved_mentions, for that send only (PCORE-917)
 */
export interface UnresolvedMention {
  id: number;
  username: string;
  display_name: string;
}

interface Notice {
  messageId: number;
  users: UnresolvedMention[];
}

// How long the notice stays, as Slack's
export const UNRESOLVED_MENTIONS_NOTICE_MS = 10_000;

// One notice at a time, for the sender's latest send. Never stored
let current: Notice | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

const set = (notice: Notice | null) => {
  clearTimeout(timer);
  timer = undefined;
  current = notice;
  if (notice) {
    timer = setTimeout(
      () => dismissUnresolvedMentions(notice.messageId),
      UNRESOLVED_MENTIONS_NOTICE_MS
    );
  }
  listeners.forEach((listener) => listener());
};

/** After a send or an edit: the notice under that message, if anyone */
export const showUnresolvedMentions = (
  messageId: number | undefined,
  users: UnresolvedMention[] | undefined
) => {
  if (messageId === undefined || !users?.length) return;
  set({ messageId, users });
};

/** Its ×, its timeout, or the next send. Only that message's, given one */
export const dismissUnresolvedMentions = (messageId?: number) => {
  if (!current) return;
  if (messageId !== undefined && current.messageId !== messageId) return;
  set(null);
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** The people the notice under this message names, or null */
export const useUnresolvedMentions = (
  messageId: number
): UnresolvedMention[] | null =>
  useSyncExternalStore(
    subscribe,
    () => (current?.messageId === messageId ? current.users : null),
    () => null
  );

/** "Bo", "Bo and Ann", "Bo, Ann and Cy" */
export const joinNames = (names: string[]) =>
  names.length <= 1
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

/** "Bo isn't in #general and won't be notified." */
export const unresolvedMentionsText = (
  users: UnresolvedMention[],
  place: string
) =>
  `${joinNames(users.map((user) => user.display_name || user.username))} ${
    users.length === 1 ? "isn't" : "aren't"
  } in ${place} and won't be notified.`;
