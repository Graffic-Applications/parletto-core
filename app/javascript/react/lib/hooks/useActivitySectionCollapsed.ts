import { useCallback, useSyncExternalStore } from "react";

/**
 * Whether the sidebar's Activity section is collapsed, kept per user and
 * organization in localStorage so it survives a reload (PCORE-797). Custom
 * sections keep theirs on the server, in their own rows; Activity has no row,
 * so it stays on the device. Expanded until the user collapses it.
 */

/** localStorage key, e.g. `parletto:activity-collapsed:5:3`. */
export const activitySectionStorageKey = (
  userId: number | string,
  organizationId: number | string
) => `parletto:activity-collapsed:${userId}:${organizationId}`;

// Fired on window when this tab changes it
const CHANGE_EVENT = "parletto:activity-collapsed-change";

const read = (key: string | null): boolean => {
  if (!key) return false;
  try {
    return window.localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
};

const write = (key: string, collapsed: boolean) => {
  try {
    if (collapsed) {
      window.localStorage.setItem(key, "1");
    } else {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Storage full or blocked: the toggle still works until a reload
  }
};

// The state changes from this tab (our event) or another one (storage)
const subscribe = (onChange: () => void) => {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
};

export function useActivitySectionCollapsed(
  userId: number | undefined,
  organizationId: number | undefined
): { collapsed: boolean; toggle: () => void } {
  const key =
    userId != null && organizationId != null
      ? activitySectionStorageKey(userId, organizationId)
      : null;
  const collapsed = useSyncExternalStore(subscribe, () => read(key));

  const toggle = useCallback(() => {
    if (!key) return;
    write(key, !read(key));
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }, [key]);

  return { collapsed, toggle };
}
