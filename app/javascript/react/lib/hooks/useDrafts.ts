import { useEffect, useState } from "react";
import { Draft, DRAFTS_CHANGED_EVENT, listDrafts } from "../utils/drafts";

/**
 * The organization's composer drafts on this device, newest first (PCORE-227).
 * Updates when this tab saves or clears a draft, and on `storage` events from
 * other tabs.
 */
export function useDrafts(organizationId: number | undefined): Draft[] {
  const [drafts, setDrafts] = useState<Draft[]>(() =>
    organizationId ? listDrafts(organizationId) : []
  );

  useEffect(() => {
    if (!organizationId) {
      setDrafts([]);
      return;
    }
    const refresh = () => setDrafts(listDrafts(organizationId));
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
  }, [organizationId]);

  return drafts;
}
