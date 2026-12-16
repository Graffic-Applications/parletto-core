import { useEffect, useRef } from "react";
import { useNotificationSubscription } from "../../contexts/NotificationsContext";
import { onNativeAppActive } from "../utils/nativeAppState";

// A phone unlocked, a tab switched back to or the cable reconnecting often
// come together; one refetch answers them all
export const FOREGROUND_REFRESH_INTERVAL_MS = 30_000;

interface Options {
  // Off while there is nothing to refresh (signed out, say)
  enabled?: boolean;
  minIntervalMs?: number;
}

/**
 * Calls +refresh+ when the user comes back: the tab becomes visible, the
 * window gets focus, the iOS or Android app comes to the foreground, or the
 * cable reconnects after a drop (broadcasts sent meanwhile were missed). At
 * most once per +minIntervalMs+, counted from when it was enabled: the
 * caller fetches then anyway. For lists a broadcast keeps current while the
 * page is open, which a phone that was asleep missed (PCORE-651).
 */
export const useRefreshOnForeground = (
  refresh: () => void,
  { enabled = true, minIntervalMs = FOREGROUND_REFRESH_INTERVAL_MS }: Options = {}
): void => {
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  const runRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!enabled) return;

    let lastRun = Date.now();
    const run = () => {
      const now = Date.now();
      if (now - lastRun < minIntervalMs) return;
      lastRun = now;
      refreshRef.current();
    };
    const runWhenVisible = () => {
      if (document.visibilityState === "visible") run();
    };

    document.addEventListener("visibilitychange", runWhenVisible);
    window.addEventListener("focus", run);
    const removeNativeListener = onNativeAppActive(run);
    runRef.current = run;

    return () => {
      document.removeEventListener("visibilitychange", runWhenVisible);
      window.removeEventListener("focus", run);
      removeNativeListener?.();
      runRef.current = null;
    };
  }, [enabled, minIntervalMs]);

  useNotificationSubscription((data) => {
    if (data.type === "reconnected") runRef.current?.();
  });
};
