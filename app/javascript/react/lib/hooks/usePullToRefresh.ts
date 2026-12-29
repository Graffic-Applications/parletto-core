import { RefObject, useCallback, useEffect, useRef, useState } from "react";
import { hapticTick } from "../utils/haptics";

// How far the content follows the finger before a release refreshes: half
// the finger's travel, so 120 px of pull
export const PULL_THRESHOLD_PX = 60;
const MAX_PULL_PX = 90;
const RESISTANCE = 0.5;
// Movement that does not yet say which way the finger is going
const SLOP_PX = 8;
// How long "Updated" shows after the refresh
export const UPDATED_SHOWN_MS = 1000;
// Dispatched (bubbling) from inside the scroller when the touch became
// something else, e.g. a long press that opened a sheet: the rest of that
// touch doesn't pull
export const CANCEL_PULL_EVENT = "parletto:cancel-pull";

export type PullStatus = "idle" | "pulling" | "ready" | "refreshing" | "done";

interface Options {
  // Off on desktop, and where there is nothing to refresh
  enabled?: boolean;
}

/**
 * Pull to refresh on a touch screen, for the phone app, which has no browser
 * reload (PCORE-727). A finger that starts with +ref+ scrolled to the top and
 * moves down pulls; let go past the threshold and +onRefresh+ runs, once,
 * with "refreshing" until it settles and "done" for a moment after. Moving
 * back up past where it started, or sideways first, leaves the touch to the
 * browser. While pulling the browser's own overscroll (Chrome's reload of
 * the whole page) is held back. Touch events, not pointer events: the
 * browser cancels a touch pointer once it starts scrolling.
 */
export const usePullToRefresh = (
  ref: RefObject<HTMLElement | null>,
  onRefresh: () => unknown,
  { enabled = true }: Options = {}
): { distance: number; status: PullStatus } => {
  const [distance, setDistance] = useState(0);
  const [status, setStatus] = useState<PullStatus>("idle");
  const onRefreshRef = useRef(onRefresh);
  onRefreshRef.current = onRefresh;
  // From the release until "Updated" goes away: no second pull meanwhile
  const busyRef = useRef(false);
  const mountedRef = useRef(true);
  const doneTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (doneTimerRef.current) clearTimeout(doneTimerRef.current);
    };
  }, []);

  const refresh = useCallback(() => {
    busyRef.current = true;
    setStatus("refreshing");
    void Promise.resolve()
      .then(() => onRefreshRef.current())
      .catch((error) => console.error("Pull to refresh failed:", error))
      .then(() => {
        if (!mountedRef.current) return;
        setStatus("done");
        doneTimerRef.current = setTimeout(() => {
          busyRef.current = false;
          setStatus("idle");
        }, UPDATED_SHOWN_MS);
      });
  }, []);

  useEffect(() => {
    const element = ref.current;
    if (!enabled || !element) return;

    let start: { x: number; y: number } | null = null;
    let pulling = false;
    let pulled = 0;

    const release = () => {
      start = null;
      if (!pulling) return;
      pulling = false;
      pulled = 0;
      setDistance(0);
      setStatus("idle");
    };

    const onTouchStart = (event: TouchEvent) => {
      start = null;
      if (busyRef.current || event.touches.length !== 1) return;
      if (element.scrollTop > 0) return;
      const touch = event.touches[0];
      start = { x: touch.clientX, y: touch.clientY };
    };

    const onTouchMove = (event: TouchEvent) => {
      if (!start) return;
      if (event.touches.length !== 1) return release();
      const touch = event.touches[0];
      const dx = touch.clientX - start.x;
      const dy = touch.clientY - start.y;

      if (!pulling) {
        if (Math.abs(dx) < SLOP_PX && Math.abs(dy) < SLOP_PX) return;
        // Up (a scroll) or sideways (a swipe): not a pull
        if (dy <= Math.abs(dx) || element.scrollTop > 0) {
          start = null;
          return;
        }
        pulling = true;
      }

      // Back up past where it started: no refresh
      if (dy <= 0) return release();

      if (event.cancelable) event.preventDefault();
      pulled = Math.min(MAX_PULL_PX, dy * RESISTANCE);
      setDistance(pulled);
      setStatus(pulled >= PULL_THRESHOLD_PX ? "ready" : "pulling");
    };

    const onTouchEnd = () => {
      const refreshes = pulling && pulled >= PULL_THRESHOLD_PX;
      release();
      if (refreshes) {
        hapticTick("impact");
        refresh();
      }
    };

    element.addEventListener("touchstart", onTouchStart, { passive: true });
    // Not passive, to hold back the browser's overscroll while pulling
    element.addEventListener("touchmove", onTouchMove, { passive: false });
    element.addEventListener("touchend", onTouchEnd);
    element.addEventListener("touchcancel", release);
    element.addEventListener(CANCEL_PULL_EVENT, release);

    return () => {
      element.removeEventListener("touchstart", onTouchStart);
      element.removeEventListener("touchmove", onTouchMove);
      element.removeEventListener("touchend", onTouchEnd);
      element.removeEventListener("touchcancel", release);
      element.removeEventListener(CANCEL_PULL_EVENT, release);
      release();
    };
  }, [ref, enabled, refresh]);

  return { distance, status };
};
