import { useEffect, useState } from "react";
import { Draft, DRAFTS_CHANGED_EVENT, listDrafts } from "../utils/drafts";

/**
 * The user's composer drafts in the organization on this device, newest first
 * (PCORE-227).
 * Updates when this tab saves or clears a draft, and on `storage` events from
 * other tabs.
 */
export function useDrafts(
  userId: number | undefined,
  organizationId: number | undefined
): Draft[] {
  const [drafts, setDrafts] = useState<Draft[]>(() =>
    userId && organizationId ? listDrafts(userId, organizationId) : []
  );

  useEffect(() => {
    if (!userId || !organizationId) {
      setDrafts([]);
      return;
    }
    const refresh = () => setDrafts(listDrafts(userId, organizationId));
    refresh();

    const onStorage = (event: StorageEvent) => {
      // A null key is localStorage.clear()
      if (event.key === null || event.key.startsWith("draft:")) refresh();
    };
    window.addEventListener(DRAFTS_CHANGED_EVENT, refresh);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(DRAFTS_CHANGED_EVENT, refresh);
      window.removeEventListener("storage", onStorage);
    };
  }, [userId, organizationId]);

  return drafts;
}
