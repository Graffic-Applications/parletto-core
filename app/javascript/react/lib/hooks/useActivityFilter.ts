import { useCallback, useSyncExternalStore } from "react";

/**
 * The Activity page's filter chip (PCORE-881), as in Slack's Activity tab:
 * All, Mentions, Threads, Reactions or Invitations. Kept per user and
 * organization in localStorage like Activity's fold
 * (useActivitySectionCollapsed), so it stays on the device. All until the
 * user picks another.
 */
export type ActivityFilter = "all" | "mentions" | "threads" | "reactions" | "invitations";

export const ACTIVITY_FILTERS: ActivityFilter[] = [
  "all",
  "mentions",
  "threads",
  "reactions",
  "invitations",
];

const isActivityFilter = (value: unknown): value is ActivityFilter =>
  ACTIVITY_FILTERS.includes(value as ActivityFilter);

/** localStorage key, e.g. `parletto:activity-filter:5:3`. */
export const activityFilterStorageKey = (
  userId: number | string,
  organizationId: number | string
) => `parletto:activity-filter:${userId}:${organizationId}`;

// Fired on window when this tab changes it
const CHANGE_EVENT = "parletto:activity-filter-change";

const read = (key: string | null): ActivityFilter => {
  if (!key) return "all";
  try {
    const stored = window.localStorage.getItem(key);
    return isActivityFilter(stored) ? stored : "all";
  } catch {
    return "all";
  }
};

// All is the default, so nothing is stored for it
const write = (key: string, filter: ActivityFilter) => {
  try {
    if (filter === "all") {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, filter);
    }
  } catch {
    // Storage full or blocked: the chip still works until a reload
  }
};

// It changes from this tab (our event) or another one (storage)
const subscribe = (onChange: () => void) => {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
};

export function useActivityFilter(
  userId: number | undefined,
  organizationId: number | undefined
): { filter: ActivityFilter; setFilter: (filter: ActivityFilter) => void } {
  const key =
    userId != null && organizationId != null
      ? activityFilterStorageKey(userId, organizationId)
      : null;
  const filter = useSyncExternalStore(subscribe, () => read(key));

  const setFilter = useCallback(
    (next: ActivityFilter) => {
      if (!key) return;
      write(key, next);
      window.dispatchEvent(new Event(CHANGE_EVENT));
    },
    [key]
  );

  return { filter, setFilter };
}
