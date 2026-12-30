import { useCallback, useMemo, useSyncExternalStore } from "react";
import type { SidebarSort } from "../utils/sidebarFilters";

/**
 * The sidebar's "Unreads only" filter and the order of each section,
 * kept per user and organization in localStorage so they survive a reload
 * (PCORE-818, PCORE-872), as Activity's fold does
 * (useActivitySectionCollapsed). There is no server-side store for the
 * sidebar's view settings, so they stay on the device. Off until the user
 * changes them; Direct messages by recent activity, other sections
 * alphabetically.
 */

/** A section with a Sort: Starred, Channels, Direct messages or one's own. */
export type SidebarSortSection = "starred" | "channels" | "direct-messages" | number;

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

/**
 * localStorage key of every section's sort but Direct messages', a JSON map
 * from "starred", "channels" or a section's id to "recent", e.g.
 * `parletto:sidebar-section-sort:5:3`.
 */
export const sectionSortStorageKey = (
  userId: number | string,
  organizationId: number | string
) => `parletto:sidebar-section-sort:${userId}:${organizationId}`;

const parseSorts = (raw: string | null): Record<string, SidebarSort> => {
  try {
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
};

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
  sortOf: (section: SidebarSortSection) => SidebarSort;
  setSort: (section: SidebarSortSection, sort: SidebarSort) => void;
} {
  const known = userId != null && organizationId != null;
  const unreadsOnlyKey = known ? unreadsOnlyStorageKey(userId, organizationId) : null;
  const dmSortKey = known ? dmSortStorageKey(userId, organizationId) : null;
  const sectionSortKey = known ? sectionSortStorageKey(userId, organizationId) : null;

  const unreadsOnly = useSyncExternalStore(subscribe, () => read(unreadsOnlyKey) === "1");
  const dmSort: SidebarSort = useSyncExternalStore(subscribe, () =>
    read(dmSortKey) === "alphabetical" ? "alphabetical" : "recent"
  );
  // The raw string is the snapshot, so an unchanged map isn't a new object
  const rawSectionSorts = useSyncExternalStore(subscribe, () => read(sectionSortKey));
  const sectionSorts = useMemo(() => parseSorts(rawSectionSorts), [rawSectionSorts]);

  const toggleUnreadsOnly = useCallback(() => {
    if (!unreadsOnlyKey) return;
    write(unreadsOnlyKey, read(unreadsOnlyKey) === "1" ? null : "1");
  }, [unreadsOnlyKey]);

  const sortOf = useCallback(
    (section: SidebarSortSection): SidebarSort =>
      section === "direct-messages"
        ? dmSort
        : sectionSorts[String(section)] === "recent"
          ? "recent"
          : "alphabetical",
    [dmSort, sectionSorts]
  );

  // Only a section's non-default sort is stored
  const setSort = useCallback(
    (section: SidebarSortSection, sort: SidebarSort) => {
      if (section === "direct-messages") {
        if (dmSortKey) write(dmSortKey, sort === "alphabetical" ? "alphabetical" : null);
        return;
      }
      if (!sectionSortKey) return;
      const sorts = parseSorts(read(sectionSortKey));
      if (sort === "recent") {
        sorts[String(section)] = "recent";
      } else {
        delete sorts[String(section)];
      }
      write(sectionSortKey, Object.keys(sorts).length > 0 ? JSON.stringify(sorts) : null);
    },
    [dmSortKey, sectionSortKey]
  );

  return { unreadsOnly, toggleUnreadsOnly, sortOf, setSort };
}
