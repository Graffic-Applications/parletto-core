import { useCallback, useSyncExternalStore } from "react";
import type { DmSort } from "../utils/sidebarFilters";

/**
 * The sidebar's "Unreads only" filter and the order of Direct messages,
 * kept per user and organization in localStorage so they survive a reload
 * (PCORE-818), as Activity's fold does (useActivitySectionCollapsed). There
 * is no server-side store for the sidebar's view settings, so they stay on
 * the device. Off and "Recent activity" until the user changes them.
 */

/** localStorage key, e.g. `parletto:sidebar-unreads-only:5:3`. */
export const unreadsOnlyStorageKey = (
  userId: number | string,
  organizationId: number | string
) => `parletto:sidebar-unreads-only:${userId}:${organizationId}`;

/** localStorage key, e.g. `parletto:sidebar-dm-sort:5:3`. */
export const dmSortStorageKey = (
  userId: number | string,
  organizationId: number | string
) => `parletto:sidebar-dm-sort:${userId}:${organizationId}`;

// Fired on window when this tab changes one
const CHANGE_EVENT = "parletto:sidebar-preferences-change";

const read = (key: string | null): string | null => {
  if (!key) return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
};

// null is the default, so nothing is stored for it
const write = (key: string, value: string | null) => {
  try {
    if (value === null) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, value);
    }
  } catch {
    // Storage full or blocked: the setting still works until a reload
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
};

// They change from this tab (our event) or another one (storage)
const subscribe = (onChange: () => void) => {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
};

export function useSidebarPreferences(
  userId: number | undefined,
  organizationId: number | undefined
): {
  unreadsOnly: boolean;
  toggleUnreadsOnly: () => void;
  dmSort: DmSort;
  setDmSort: (sort: DmSort) => void;
} {
  const known = userId != null && organizationId != null;
  const unreadsOnlyKey = known ? unreadsOnlyStorageKey(userId, organizationId) : null;
  const dmSortKey = known ? dmSortStorageKey(userId, organizationId) : null;

  const unreadsOnly = useSyncExternalStore(subscribe, () => read(unreadsOnlyKey) === "1");
  const dmSort: DmSort = useSyncExternalStore(subscribe, () =>
    read(dmSortKey) === "alphabetical" ? "alphabetical" : "recent"
  );

  const toggleUnreadsOnly = useCallback(() => {
    if (!unreadsOnlyKey) return;
    write(unreadsOnlyKey, read(unreadsOnlyKey) === "1" ? null : "1");
  }, [unreadsOnlyKey]);

  const setDmSort = useCallback(
    (sort: DmSort) => {
      if (!dmSortKey) return;
      write(dmSortKey, sort === "alphabetical" ? "alphabetical" : null);
    },
    [dmSortKey]
  );

  return { unreadsOnly, toggleUnreadsOnly, dmSort, setDmSort };
}
