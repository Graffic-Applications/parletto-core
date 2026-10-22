import { useRef, useCallback } from "react";

interface UseLongPressOptions {
  onLongPress: (e: TouchEvent | MouseEvent) => void;
  onClick?: (e: TouchEvent | MouseEvent) => void;
  delay?: number;
  threshold?: number; // Maximum distance the touch can move before canceling
}

export const useLongPress = ({
  onLongPress,
  onClick,
  delay = 500,
  threshold = 10,
}: UseLongPressOptions) => {
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const startPosRef = useRef<{ x: number; y: number } | null>(null);
  const isLongPressRef = useRef(false);

  const start = useCallback(
    (e: TouchEvent | MouseEvent) => {
      // Get initial position
      const clientX =
        "touches" in e ? e.touches[0]?.clientX : e.clientX;
      const clientY =
        "touches" in e ? e.touches[0]?.clientY : e.clientY;

      if (clientX !== undefined && clientY !== undefined) {
        startPosRef.current = { x: clientX, y: clientY };
      }

      isLongPressRef.current = false;

      timeoutRef.current = setTimeout(() => {
        isLongPressRef.current = true;
        onLongPress(e);
      }, delay);
    },
    [onLongPress, delay]
  );

  const clear = useCallback(
    (e: TouchEvent | MouseEvent, shouldTriggerClick = true) => {
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
        timeoutRef.current = null;
      }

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
    },
    [onClick, threshold]
  );

  return {
    onTouchStart: (e: React.TouchEvent) => start(e.nativeEvent),
    onTouchEnd: (e: React.TouchEvent) => clear(e.nativeEvent),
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

