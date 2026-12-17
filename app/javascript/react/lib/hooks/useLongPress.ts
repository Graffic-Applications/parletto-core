import { useRef, useCallback, useEffect } from "react";

interface UseLongPressOptions {
  onLongPress: (e: TouchEvent | MouseEvent) => void;
  onClick?: (e: TouchEvent | MouseEvent) => void;
  delay?: number;
  threshold?: number; // Maximum distance the touch can move before canceling
  // False leaves this press to the browser: no timer, and its native
  // context menu (a link's or an image's) is not held back
  shouldStart?: (e: TouchEvent | MouseEvent) => boolean;
}

// How long to swallow the compatibility click that follows a long press
export const CLICK_SUPPRESS_MS = 600;

export const useLongPress = ({
  onLongPress,
  onClick,
  delay = 500,
  threshold = 10,
  shouldStart,
}: UseLongPressOptions) => {
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const startPosRef = useRef<{ x: number; y: number } | null>(null);
  const isLongPressRef = useRef(false);
  const isTouchPressRef = useRef(false);
  const removeClickSuppressorRef = useRef<(() => void) | null>(null);
  const removeScrollListenerRef = useRef<(() => void) | null>(null);

  // After a long press fires, the browser may still synthesize mousedown/click
  // on whatever is under the finger (e.g. the bottom sheet backdrop). Swallow
  // the next click, until the next touch starts or a short timeout passes.
  const suppressNextClick = useCallback(() => {
    removeClickSuppressorRef.current?.();

    const swallowClick = (e: MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      remove();
    };
    const remove = () => {
      window.removeEventListener("click", swallowClick, true);
      window.removeEventListener("touchstart", remove, true);
      clearTimeout(timer);
      removeClickSuppressorRef.current = null;
    };
    const timer = setTimeout(remove, CLICK_SUPPRESS_MS);

    window.addEventListener("click", swallowClick, true);
    window.addEventListener("touchstart", remove, true);
    removeClickSuppressorRef.current = remove;
  }, []);

  useEffect(
    () => () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      removeClickSuppressorRef.current?.();
      removeScrollListenerRef.current?.();
    },
    []
  );

  // A scroll while the finger is down makes it a scroll, not a press, even
  // when the browser takes the gesture over before the finger moves far
  const cancelOnScroll = useCallback(() => {
    removeScrollListenerRef.current?.();
    const cancel = () => {
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
        timeoutRef.current = null;
      }
      remove();
    };
    const remove = () => {
      window.removeEventListener("scroll", cancel, true);
      removeScrollListenerRef.current = null;
    };
    window.addEventListener("scroll", cancel, true);
    removeScrollListenerRef.current = remove;
  }, []);

  const start = useCallback(
    (e: TouchEvent | MouseEvent) => {
      isLongPressRef.current = false;
      isTouchPressRef.current = false;
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
      startPosRef.current = null;
      if (shouldStart && !shouldStart(e)) return;

      // Get initial position
      const clientX =
        "touches" in e ? e.touches[0]?.clientX : e.clientX;
      const clientY =
        "touches" in e ? e.touches[0]?.clientY : e.clientY;

      if (clientX !== undefined && clientY !== undefined) {
        startPosRef.current = { x: clientX, y: clientY };
      }

      isTouchPressRef.current = "touches" in e;

      cancelOnScroll();
      timeoutRef.current = setTimeout(() => {
        timeoutRef.current = null;
        removeScrollListenerRef.current?.();
        isLongPressRef.current = true;
        onLongPress(e);
      }, delay);
    },
    [onLongPress, delay, shouldStart, cancelOnScroll]
  );

  const clear = useCallback(
    (e: TouchEvent | MouseEvent, shouldTriggerClick = true) => {
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
        timeoutRef.current = null;
      }
      removeScrollListenerRef.current?.();

      // Check if touch moved too far
      if (startPosRef.current) {
        const clientX =
          "touches" in e
            ? e.changedTouches[0]?.clientX ?? e.touches[0]?.clientX
            : e.clientX;
        const clientY =
          "touches" in e
            ? e.changedTouches[0]?.clientY ?? e.touches[0]?.clientY
            : e.clientY;

        if (clientX !== undefined && clientY !== undefined) {
          const distance = Math.sqrt(
            Math.pow(clientX - startPosRef.current.x, 2) +
              Math.pow(clientY - startPosRef.current.y, 2)
          );

          if (distance > threshold) {
            shouldTriggerClick = false;
          }
        }
      }

      // Only trigger click if it wasn't a long press and didn't move too far
      if (shouldTriggerClick && !isLongPressRef.current && onClick) {
        onClick(e);
      }

      startPosRef.current = null;
      isTouchPressRef.current = false;
    },
    [onClick, threshold]
  );

  return {
    onTouchStart: (e: React.TouchEvent) => start(e.nativeEvent),
    onTouchEnd: (e: React.TouchEvent) => {
      if (isLongPressRef.current) {
        // Cancel the compatibility mouse events (mousedown/click) that would
        // otherwise land on whatever the long press just opened.
        e.preventDefault();
        suppressNextClick();
      }
      clear(e.nativeEvent);
    },
    onTouchCancel: (e: React.TouchEvent) => clear(e.nativeEvent, false),
    onTouchMove: (e: React.TouchEvent) => {
      // Cancel if moved too far
      if (startPosRef.current) {
        const touch = e.touches[0] || e.changedTouches[0];
        if (touch) {
          const distance = Math.sqrt(
            Math.pow(touch.clientX - startPosRef.current.x, 2) +
              Math.pow(touch.clientY - startPosRef.current.y, 2)
          );
          if (distance > threshold) {
            clear(e.nativeEvent, false);
          }
        }
      }
    },
    onContextMenu: (e: React.MouseEvent) => {
      // A touch long press shows the native context menu on Android; keep it
      // from covering ours. Desktop right-click is left alone.
      if (isTouchPressRef.current) {
        e.preventDefault();
      }
    },
    onMouseDown: (e: React.MouseEvent) => {
      // Only handle mouse events on non-touch devices
      if (!("ontouchstart" in window)) {
        start(e.nativeEvent);
      }
    },
    onMouseUp: (e: React.MouseEvent) => {
      if (!("ontouchstart" in window)) {
        clear(e.nativeEvent);
      }
    },
    onMouseLeave: (e: React.MouseEvent) => {
      if (!("ontouchstart" in window)) {
        clear(e.nativeEvent, false);
      }
    },
  };
};
