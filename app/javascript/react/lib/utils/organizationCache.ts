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

import type { Channel, Organization, User } from "../../types";

export interface CachedOrganizations {
  organizations: Organization[];
  currentOrganizationId: number | null;
}

export type SidebarKind = "channels" | "directMessages";

const USER_KEY = /^user:(\d+)$/;
const ORGANIZATIONS_KEY = /^organizations:(\d+)$/;
const SIDEBAR_KEY = /^sidebar:(\d+):\d+:(channels|directMessages)$/;

const userKey = (userId: number) => `user:${userId}`;

const organizationsKey = (userId: number) => `organizations:${userId}`;

const sidebarKey = (userId: number, organizationId: number, kind: SidebarKind) =>
  `sidebar:${userId}:${organizationId}:${kind}`;

/** The user a cache key belongs to, or null for keys that aren't ours. */
const keyUserId = (key: string): number | null => {
  const match =
    USER_KEY.exec(key) ?? ORGANIZATIONS_KEY.exec(key) ?? SIDEBAR_KEY.exec(key);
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
}

/** Forget every user's, when nobody is signed in. */
export function clearAllOrganizationCaches(): void {
  removeKeys(() => true);
}
