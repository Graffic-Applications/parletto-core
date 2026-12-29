// The searches the user ran, listed under the empty search box as Slack's
// search start screen does (PCORE-845). Kept on this device only, in
// localStorage under `recentSearches:<user>:<org>`: the user is in the key
// so a shared browser never shows one person's searches to the next, and
// sign-out drops them with the drafts.

export const RECENT_SEARCHES_LIMIT = 8;

const KEY_PATTERN = /^recentSearches:(\d+):/;

export const recentSearchesKey = (userId: number, organizationId: number | string) =>
  `recentSearches:${userId}:${organizationId}`;

/** The user's searches in the organization, newest first. */
export function readRecentSearches(userId: number, organizationId: number | string): string[] {
  try {
    const parsed: unknown = JSON.parse(
      window.localStorage.getItem(recentSearchesKey(userId, organizationId)) ?? "[]"
    );
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string").slice(0, RECENT_SEARCHES_LIMIT)
      : [];
  } catch {
    return [];
  }
}

function write(userId: number, organizationId: number | string, searches: string[]): string[] {
  try {
    const key = recentSearchesKey(userId, organizationId);
    if (searches.length === 0) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, JSON.stringify(searches));
  } catch {
    // Ignore storage errors (private mode, full storage)
  }
  return searches;
}

/** Put `query` first, dropping an earlier copy (any case) and the oldest past the limit. */
export function rememberSearch(userId: number, organizationId: number | string, query: string): string[] {
  const text = query.trim().replace(/\s+/g, " ");
  const current = readRecentSearches(userId, organizationId);
  if (!text) return current;
  const rest = current.filter((item) => item.toLowerCase() !== text.toLowerCase());
  return write(userId, organizationId, [text, ...rest].slice(0, RECENT_SEARCHES_LIMIT));
}

export function forgetSearch(userId: number, organizationId: number | string, query: string): string[] {
  return write(
    userId,
    organizationId,
    readRecentSearches(userId, organizationId).filter((item) => item !== query)
  );
}

export function clearRecentSearches(userId: number, organizationId: number | string): string[] {
  return write(userId, organizationId, []);
}

/** Remove the user's searches on this device, in every organization. */
export function clearUserRecentSearches(userId: number): void {
  try {
    const storage = window.localStorage;
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key && KEY_PATTERN.exec(key)?.[1] === String(userId)) keys.push(key);
    }
    keys.forEach((key) => storage.removeItem(key));
  } catch {
    // Ignore storage errors
  }
}
