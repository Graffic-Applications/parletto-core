import { useCallback, useEffect, useState } from "react";
import {
  UPDATE_AVAILABLE_EVENT,
  UpdateAvailableDetail,
  availableBuild,
  checkServerBuild,
} from "../utils/appBuild";
import { onNativeAppActive } from "../utils/nativeAppState";

// Coming back to the app (a tab switched back to, a phone unlocked) asks at
// most this often; focus and visibilitychange often come together
export const UPDATE_CHECK_MIN_INTERVAL_MS = 10_000;
// A tab left open and in view, where no API call may happen for a while
export const UPDATE_POLL_INTERVAL_MS = 15 * 60_000;

/**
 * The build Parletto was redeployed with since this page loaded, or null
 * (PCORE-714). Every API response is compared (lib/utils/appBuild.ts); this
 * also asks GET /api/v1/version when the app comes back to the foreground
 * and every 15 minutes while it is in view. dismiss() hides the build until
 * a different one is seen.
 */
export const useUpdateAvailable = (): {
  build: string | null;
  dismiss: () => void;
} => {
  const [build, setBuild] = useState<string | null>(availableBuild);
  const [dismissed, setDismissed] = useState<string | null>(null);

  useEffect(() => {
    const onAvailable = (event: Event) => {
      setBuild((event as CustomEvent<UpdateAvailableDetail>).detail.build);
    };
    window.addEventListener(UPDATE_AVAILABLE_EVENT, onAvailable);
    // Seen between the first render and this effect
    setBuild(availableBuild());

    let lastCheck = Date.now();
    const check = () => {
      const now = Date.now();
      if (now - lastCheck < UPDATE_CHECK_MIN_INTERVAL_MS) return;
      lastCheck = now;
      void checkServerBuild();
    };
    const checkWhenVisible = () => {
      if (document.visibilityState === "visible") check();
    };

    document.addEventListener("visibilitychange", checkWhenVisible);
    window.addEventListener("focus", check);
    const removeNativeListener = onNativeAppActive(check);
    const poll = window.setInterval(checkWhenVisible, UPDATE_POLL_INTERVAL_MS);

    return () => {
      window.removeEventListener(UPDATE_AVAILABLE_EVENT, onAvailable);
      document.removeEventListener("visibilitychange", checkWhenVisible);
      window.removeEventListener("focus", check);
      removeNativeListener?.();
      window.clearInterval(poll);
    };
  }, []);

  const dismiss = useCallback(() => setDismissed(build), [build]);

  return { build: build && build !== dismissed ? build : null, dismiss };
};
