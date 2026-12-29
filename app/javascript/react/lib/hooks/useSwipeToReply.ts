import React, { useCallback, useEffect, useRef, useState } from "react";
import { hapticTick } from "../utils/haptics";
import { startsAtBackEdge } from "./useEdgeSwipeBack";

// The reply icon shows from here on
export const SWIPE_SHOW_PX = 40;
// Let go past this and the thread opens
export const SWIPE_OPEN_PX = 56;
// The row follows the finger no further
export const SWIPE_MAX_PX = 72;
// Movement that does not yet say which way the finger is going: the same as
// useLongPress's threshold, so a swipe has always cancelled the long press
const SLOP_PX = 10;
// useLongPress's delay: a finger still down that long was a long press
const LONG_PRESS_MS = 500;
// A click this soon after a swipe came from the swipe's finger
const CLICK_AFTER_SWIPE_MS = 500;
const SNAP_BACK = "transform 150ms ease-out";

export type SwipePhase = "idle" | "shown" | "ready";

interface Options {
  // Off for mice, in the thread panel, and wherever there's no thread
  enabled: boolean;
  onReply: () => void;
}

const motionReduced = () =>
  "reducedMotion" in document.documentElement.dataset;

/**
 * Slack's swipe to reply on a touch screen (PCORE-844): drag a message
 * row to the right and it follows the finger (up to SWIPE_MAX_PX) with a
 * reply icon behind it; let go past SWIPE_OPEN_PX and +onReply+ runs, any
 * earlier and it snaps back. A move that starts mostly vertical, or
 * leftward, is left to the browser (a scroll, a pull to refresh), and so is
 * a finger that stayed put long enough for a long press. With Reduce
 * motion the row stays put; the icon still shows and the release still
 * replies.
 *
 * Put +rowRef+ on the row, with touch-action: pan-y, and +iconRef+ on the
 * icon inside it: the icon is moved back by the row's offset so it stays
 * at the left edge. The offset is written straight to the DOM, so the row
 * doesn't re-render on every move; +phase+ only changes at the thresholds.
 */
export const useSwipeToReply = ({ enabled, onReply }: Options) => {
  const rowRef = useRef<HTMLElement | null>(null);
  const iconRef = useRef<HTMLElement | null>(null);
  const [phase, setPhase] = useState<SwipePhase>("idle");
  const startRef = useRef<{
    x: number;
    y: number;
    id: number;
    at: number;
  } | null>(null);
  const swipingRef = useRef(false);
  const offsetRef = useRef(0);
  const swipedAtRef = useRef(0);
  // This swipe has ticked at the threshold already
  const tickedRef = useRef(false);
  const onReplyRef = useRef(onReply);
  onReplyRef.current = onReply;

  const place = useCallback((offset: number, animate: boolean) => {
    offsetRef.current = offset;
    const shown = motionReduced() ? 0 : offset;
    const transition = animate && !motionReduced() ? SNAP_BACK : "";
    for (const [element, x] of [
      [rowRef.current, shown],
      [iconRef.current, -shown],
    ] as const) {
      if (!element) continue;
      element.style.transition = transition;
      element.style.transform = x ? `translateX(${x}px)` : "";
    }
    setPhase(
      offset >= SWIPE_OPEN_PX
        ? "ready"
        : offset >= SWIPE_SHOW_PX
          ? "shown"
          : "idle"
    );
  }, []);

  const end = useCallback(
    (event: React.PointerEvent, replies: boolean) => {
      const start = startRef.current;
      if (!start || start.id !== event.pointerId) return;
      startRef.current = null;
      if (!swipingRef.current) return;
      swipingRef.current = false;
      swipedAtRef.current = Date.now();
      const opens = replies && offsetRef.current >= SWIPE_OPEN_PX;
      place(0, true);
      if (opens) onReplyRef.current();
    },
    [place]
  );

  // Turned off mid-swipe (the long-press sheet opened): back in place
  useEffect(() => {
    if (enabled || !startRef.current) return;
    startRef.current = null;
    if (swipingRef.current) {
      swipingRef.current = false;
      place(0, true);
    }
  }, [enabled, place]);

  const onPointerDown = (event: React.PointerEvent) => {
    startRef.current = null;
    if (!enabled || event.pointerType === "mouse" || event.isPrimary === false) {
      return;
    }
    // At the left edge the swipe goes back (useEdgeSwipeBack)
    if (startsAtBackEdge(event.clientX)) return;
    startRef.current = {
      x: event.clientX,
      y: event.clientY,
      id: event.pointerId,
      at: Date.now(),
    };
  };

  const onPointerMove = (event: React.PointerEvent) => {
    const start = startRef.current;
    if (!start || start.id !== event.pointerId) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;

    if (!swipingRef.current) {
      if (Math.abs(dx) <= SLOP_PX && Math.abs(dy) <= SLOP_PX) return;
      // Up, down or left first, or after a long press: not a swipe
      if (dx <= Math.abs(dy) || Date.now() - start.at >= LONG_PRESS_MS) {
        startRef.current = null;
        return;
      }
      swipingRef.current = true;
      tickedRef.current = false;
      // Only now, so a tap's click still lands where the finger was
      (event.currentTarget as Element).setPointerCapture?.(event.pointerId);
    }

    const offset = Math.max(0, Math.min(SWIPE_MAX_PX, dx));
    place(offset, false);
    // Once per swipe, not again when the finger comes back over it
    if (offset >= SWIPE_OPEN_PX && !tickedRef.current) {
      tickedRef.current = true;
      hapticTick("select");
    }
  };

  // The swipe's finger may still make a click on what it started on
  const onClickCapture = (event: React.MouseEvent) => {
    if (Date.now() - swipedAtRef.current < CLICK_AFTER_SWIPE_MS) {
      event.preventDefault();
      event.stopPropagation();
    }
  };

  return {
    rowRef,
    iconRef,
    phase,
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: (event: React.PointerEvent) => end(event, true),
      onPointerCancel: (event: React.PointerEvent) => end(event, false),
      onClickCapture,
    },
  };
};
