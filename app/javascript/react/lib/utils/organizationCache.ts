// The last known organizations and sidebar, kept in localStorage so the app
// opens straight into them instead of "Loading organization..." on every
// launch (PCORE-650). Only a hint: the server is asked again in the
// background and its answer replaces this one.
//
// `organizations:<user>` holds the user's organizations and the session's
// current one from the last list(). `sidebar:<user>:<org>:<kind>` holds an
// organization's channels or DMs. The user is in every key so a shared
// browser never shows one person's organizations to the next; saving for one
// user drops any other user's entries, and sign-out or a 401 drops them all.
//
// `user:<user>` holds the user's own last /users/current answer, so the app
// shell draws before that request returns too (PCORE-654). The layout says
// whose it is (body[data-user-id]); nothing is read without it.
//
// `conversations:<user>` holds the last page of the conversations and
// threads the user opened most recently (PCORE-879): the channel itself and
// its newest messages, so a phone opened offline still shows what was read
// last. Newest first, and dropped from the oldest once it outgrows its
// share of storage. Signing out drops the cached app page too
// (offlineShell.ts), so nothing of theirs opens offline after.

import type {
  Channel,
  ChannelWithMembership,
  Message,
  Organization,
  User,
} from "../../types";
import { clearOfflineShell } from "./offlineShell";

export interface CachedOrganizations {
  organizations: Organization[];
  currentOrganizationId: number | null;
}

export type SidebarKind = "channels" | "directMessages";

const USER_KEY = /^user:(\d+)$/;
const ORGANIZATIONS_KEY = /^organizations:(\d+)$/;
const SIDEBAR_KEY = /^sidebar:(\d+):\d+:(channels|directMessages)$/;
const CONVERSATIONS_KEY = /^conversations:(\d+)$/;

const userKey = (userId: number) => `user:${userId}`;

const organizationsKey = (userId: number) => `organizations:${userId}`;

const sidebarKey = (userId: number, organizationId: number, kind: SidebarKind) =>
  `sidebar:${userId}:${organizationId}:${kind}`;

/** The user a cache key belongs to, or null for keys that aren't ours. */
const keyUserId = (key: string): number | null => {
  const match =
    USER_KEY.exec(key) ??
    ORGANIZATIONS_KEY.exec(key) ??
    SIDEBAR_KEY.exec(key) ??
    CONVERSATIONS_KEY.exec(key);
  return match ? Number(match[1]) : null;
};

const removeKeys = (matches: (userId: number) => boolean) => {
  try {
    const storage = window.localStorage;
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      const userId = key === null ? null : keyUserId(key);
      if (key !== null && userId !== null && matches(userId)) keys.push(key);
    }
    keys.forEach((key) => storage.removeItem(key));
  } catch {
    // Ignore storage errors
  }
};

const read = (key: string): unknown => {
  try {
    const value = window.localStorage.getItem(key);
    return value ? JSON.parse(value) : null;
  } catch {
    return null;
  }
};

const write = (userId: number, key: string, value: unknown) => {
  // Someone else signed in on this browser before
  removeKeys((id) => id !== userId);
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Full or disabled storage: the app just loads as before
  }
};

export function readCachedUser(userId: number): User | null {
  const value = read(userKey(userId)) as User | null;
  return value && typeof value === "object" && value.id === userId
    ? value
    : null;
}

export function cacheUser(user: User): void {
  write(user.id, userKey(user.id), user);
}

export function readCachedOrganizations(
  userId: number
): CachedOrganizations | null {
  const value = read(organizationsKey(userId)) as CachedOrganizations | null;
  if (!value || !Array.isArray(value.organizations)) return null;
  return {
    organizations: value.organizations,
    currentOrganizationId:
      typeof value.currentOrganizationId === "number"
        ? value.currentOrganizationId
        : null,
  };
}

export function cacheOrganizations(
  userId: number,
  organizations: Organization[],
  currentOrganizationId: number | null
): void {
  write(userId, organizationsKey(userId), {
    organizations,
    currentOrganizationId,
  });
  // The sidebars of organizations they left or that are gone
  const ids = new Set(organizations.map((o) => String(o.id)));
  try {
    const storage = window.localStorage;
    const stale: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      const parts = key?.split(":");
      if (
        key &&
        SIDEBAR_KEY.test(key) &&
        parts?.[1] === String(userId) &&
        !ids.has(parts[2])
      ) {
        stale.push(key);
      }
    }
    stale.forEach((key) => storage.removeItem(key));
  } catch {
    // Ignore storage errors
  }
}

export function readCachedSidebar(
  userId: number,
  organizationId: number,
  kind: SidebarKind
): Channel[] | undefined {
  const value = read(sidebarKey(userId, organizationId, kind));
  return Array.isArray(value) ? (value as Channel[]) : undefined;
}

export function cacheSidebar(
  userId: number,
  organizationId: number,
  kind: SidebarKind,
  channels: Channel[]
): void {
  write(userId, sidebarKey(userId, organizationId, kind), channels);
}

/** Forget what this device knows of the user's organizations. */
export function clearOrganizationCache(userId: number): void {
  removeKeys((id) => id === userId);
  clearOfflineShell();
}

/** Forget every user's, when nobody is signed in. */
export function clearAllOrganizationCaches(): void {
  removeKeys(() => true);
  clearOfflineShell();
}

// Conversations (PCORE-879)

/** Messages kept per conversation or thread: about a screen and a half */
export const CONVERSATION_MESSAGES = 50;
/** Conversations and threads kept, newest first */
export const CONVERSATION_ENTRIES = 20;
/** The whole store's size cap, in characters of JSON */
export const CONVERSATIONS_MAX_SIZE = 2_000_000;

export interface CachedConversation {
  /** The channel as /api/v1/channels/:id last answered */
  channel?: ChannelWithMembership;
  /** Its newest messages, oldest first */
  messages: Message[];
  hasMore: boolean;
  /** The synced_at the messages are up to date with, for the catch-up */
  syncedAt?: string;
}

export interface CachedThread {
  rootMessage: Message;
  /** Its newest replies, oldest first */
  replies: Message[];
  hasMore: boolean;
  olderReplyCount: number;
  syncedAt?: string;
}

interface ConversationEntry {
  key: string;
  value: CachedConversation | CachedThread;
}

const conversationsKey = (userId: number) => `conversations:${userId}`;

const channelEntryKey = (channelId: number) => `channel:${channelId}`;

const threadEntryKey = (channelId: number, rootId: number) =>
  `thread:${channelId}:${rootId}`;

const readEntries = (userId: number): ConversationEntry[] => {
  const value = read(conversationsKey(userId));
  return Array.isArray(value)
    ? (value as ConversationEntry[]).filter(
        (entry) => entry && typeof entry.key === "string" && entry.value
      )
    : [];
};

const findEntry = (userId: number, key: string) =>
  readEntries(userId).find((entry) => entry.key === key)?.value;

// The entry goes first; the oldest go while there are too many or the
// whole is over the cap. One entry over the cap alone is not kept.
const putEntry = (
  userId: number,
  key: string,
  update: (current: ConversationEntry["value"] | undefined) =>
    | ConversationEntry["value"]
    | null
) => {
  const entries = readEntries(userId);
  const current = entries.find((entry) => entry.key === key)?.value;
  const value = update(current);
  if (!value) return;
  const kept = [
    { key, value },
    ...entries.filter((entry) => entry.key !== key),
  ].slice(0, CONVERSATION_ENTRIES);
  let json = JSON.stringify(kept);
  while (json.length > CONVERSATIONS_MAX_SIZE && kept.length > 0) {
    kept.pop();
    json = JSON.stringify(kept);
  }
  write(userId, conversationsKey(userId), kept);
};

const newest = (messages: Message[]) =>
  messages.slice(-CONVERSATION_MESSAGES);

export function readCachedConversation(
  userId: number,
  channelId: number
): CachedConversation | undefined {
  const value = findEntry(userId, channelEntryKey(channelId)) as
    | CachedConversation
    | undefined;
  return value && Array.isArray(value.messages) ? value : undefined;
}

/** Keep the newest page of a channel's messages, as the list shows them. */
export function cacheConversationMessages(
  userId: number,
  channelId: number,
  messages: Message[],
  hasMore: boolean,
  syncedAt: string | undefined
): void {
  const kept = newest(messages);
  putEntry(userId, channelEntryKey(channelId), (current) => ({
    ...(current as CachedConversation | undefined),
    messages: kept,
    hasMore: hasMore || kept.length < messages.length,
    syncedAt,
  }));
}

/** Keep the channel's own details (its header, membership, read point). */
export function cacheConversationChannel(
  userId: number,
  channel: ChannelWithMembership
): void {
  putEntry(userId, channelEntryKey(channel.id), (current) => ({
    messages: [],
    hasMore: true,
    ...(current as CachedConversation | undefined),
    channel,
  }));
}

export function readCachedThread(
  userId: number,
  channelId: number,
  rootId: number
): CachedThread | undefined {
  const value = findEntry(userId, threadEntryKey(channelId, rootId)) as
    | CachedThread
    | undefined;
  return value?.rootMessage && Array.isArray(value.replies) ? value : undefined;
}

export function cacheThread(
  userId: number,
  channelId: number,
  thread: CachedThread
): void {
  const replies = newest(thread.replies);
  putEntry(userId, threadEntryKey(channelId, thread.rootMessage.id), () => ({
    ...thread,
    replies,
    hasMore: thread.hasMore || replies.length < thread.replies.length,
    olderReplyCount:
      thread.olderReplyCount + (thread.replies.length - replies.length),
  }));
}
