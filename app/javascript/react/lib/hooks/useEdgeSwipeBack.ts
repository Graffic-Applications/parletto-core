import { RefObject, useEffect, useRef } from "react";
import { hapticTick } from "../utils/haptics";
import { canGoBack, goBack, topOverlay } from "../utils/shellBack";

// A touch that starts this close to the left edge is a swipe back
export const EDGE_BACK_ZONE_PX = 24;
// Let go past this and it goes back
export const EDGE_BACK_THRESHOLD_PX = 80;
// The content follows the finger no further
export const EDGE_BACK_MAX_PX = 96;
// Movement that does not yet say which way the finger is going, as in
// useSwipeToReply
const SLOP_PX = 10;
const SNAP_BACK = "translate 150ms ease-out";

interface Options {
  // Phones with the content pane showing, outside the iOS app
  enabled: boolean;
  // What moves with the finger when no dialog or sheet is open
  contentRef: RefObject<HTMLElement | null>;
  // Defaults: lib/utils/shellBack's
  canGoBack?: () => boolean;
  onBack?: () => void;
}

// Mounted swipes, for swipe to reply to leave the edge to
let installed = 0;

/** The touch starting here belongs to the swipe back, not to anything under it */
export function startsAtBackEdge(clientX: number): boolean {
  return installed > 0 && clientX <= EDGE_BACK_ZONE_PX;
}

// A full-screen layer outside the content pane that the swipe closes, such
// as the phone's search overlay
export const BACK_SWIPE_SURFACE_ATTRIBUTE = "data-back-swipe-surface";

const surface = (): HTMLElement | null => {
  const surfaces = document.querySelectorAll<HTMLElement>(
    `[${BACK_SWIPE_SURFACE_ATTRIBUTE}]`
  );
  return surfaces[surfaces.length - 1] ?? null;
};

const motionReduced = () =>
  "reducedMotion" in document.documentElement.dataset;

/**
 * Slack's swipe back on a phone (PCORE-867): a touch that starts within
 * EDGE_BACK_ZONE_PX of the left edge and drags right goes back one level,
 * from a channel to the sidebar, from a thread, document or sheet to the
 * conversation. The screen it leaves follows the finger (up to
 * EDGE_BACK_MAX_PX); let go past EDGE_BACK_THRESHOLD_PX and it goes back,
 * any earlier and it snaps back. A move that starts mostly vertical is left
 * to the browser, and nothing moves when there is nowhere to go back to.
 *
 * Touch events on the document: the swipe may start over anything (a
 * message, a dialog in a portal). They are passive, as a listener that
 * isn't would hold every touch on the page for the main thread; the
 * browser locks a sideways drag to its axis, so nothing scrolls under the
 * swipe, and overscroll-behavior-x keeps the browser's own swipe back out
 * of it. The offset goes in the CSS translate property, so it adds to the
 * slide-in's and a dialog's own transform.
 */
export const useEdgeSwipeBack = ({
  enabled,
  contentRef,
  canGoBack: canGoBackOption = canGoBack,
  onBack = goBack,
}: Options) => {
  const optionsRef = useRef({ canGoBack: canGoBackOption, onBack });
  optionsRef.current = { canGoBack: canGoBackOption, onBack };

  useEffect(() => {
    if (!enabled) return;
    installed += 1;
    const root = document.documentElement;
    const overscroll = root.style.overscrollBehaviorX;
    root.style.overscrollBehaviorX = "none";

    let start: { x: number; y: number } | null = null;
    let target: HTMLElement | null = null;
    let offset = 0;
    let ticked = false;

    const place = (element: HTMLElement, x: number, animate: boolean) => {
      const shown = motionReduced() ? 0 : x;
      element.style.transition = animate && !motionReduced() ? SNAP_BACK : "";
      element.style.translate = shown ? `${shown}px 0` : "";
    };

    // Back in place: snapped back, or gone back from
    const finish = (back: boolean) => {
      const element = target;
      const passed = offset >= EDGE_BACK_THRESHOLD_PX;
      start = null;
      target = null;
      offset = 0;
      if (!element) return;
      place(element, 0, true);
      if (back && passed) optionsRef.current.onBack();
    };

    const onTouchStart = (event: TouchEvent) => {
      if (target) finish(false);
      start = null;
      if (event.touches.length !== 1) return;
      const touch = event.touches[0];
      if (touch.clientX > EDGE_BACK_ZONE_PX) return;
      start = { x: touch.clientX, y: touch.clientY };
    };

    const onTouchMove = (event: TouchEvent) => {
      if (!start) return;
      if (event.touches.length !== 1) return finish(false);
      const touch = event.touches[0];
      const dx = touch.clientX - start.x;
      const dy = touch.clientY - start.y;

      if (!target) {
        if (Math.abs(dx) <= SLOP_PX && Math.abs(dy) <= SLOP_PX) return;
        // Up, down or left first: a scroll, not a swipe back
        if (dx <= Math.abs(dy) || !optionsRef.current.canGoBack()) {
          start = null;
          return;
        }
        target = topOverlay() ?? surface() ?? contentRef.current;
        if (!target) {
          start = null;
          return;
        }
        ticked = false;
      }

      offset = Math.max(0, Math.min(EDGE_BACK_MAX_PX, dx));
      place(target, offset, false);
      // Once per swipe, not again when the finger comes back over it
      if (offset >= EDGE_BACK_THRESHOLD_PX && !ticked) {
        ticked = true;
        hapticTick("select");
      }
    };

    const onTouchEnd = () => finish(true);
    const onTouchCancel = () => finish(false);

    const listening = { passive: true, capture: true };
    document.addEventListener("touchstart", onTouchStart, listening);
    document.addEventListener("touchmove", onTouchMove, listening);
    document.addEventListener("touchend", onTouchEnd, listening);
    document.addEventListener("touchcancel", onTouchCancel, listening);
    return () => {
      installed -= 1;
      root.style.overscrollBehaviorX = overscroll;
      if (target) place(target, 0, false);
      document.removeEventListener("touchstart", onTouchStart, { capture: true });
      document.removeEventListener("touchmove", onTouchMove, { capture: true });
      document.removeEventListener("touchend", onTouchEnd, { capture: true });
      document.removeEventListener("touchcancel", onTouchCancel, { capture: true });
    };
  }, [enabled, contentRef]);
};
