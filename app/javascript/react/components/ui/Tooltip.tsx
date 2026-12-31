import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

interface TooltipProps {
  // What the wrapped control does, e.g. "Reply in thread"
  label: string;
  children: React.ReactNode;
  // How long the pointer rests on the control before the tooltip shows
  delay?: number;
  // A tap shows it too, and a second tap or one elsewhere hides it: a phone
  // has no hover for a label that only tells something (not a control's name)
  showOnTap?: boolean;
}

// How long a hover takes to open a tooltip, in milliseconds
export const TOOLTIP_DELAY = 400;

// How far a tooltip keeps from the window's sides, in pixels
const EDGE_MARGIN = 8;

// A click, or focus put back after a menu chosen with the mouse, focuses the
// control too; only focus the browser would ring brings the tooltip
const isKeyboardFocus = (element: Element) => {
  try {
    return element.matches(":focus-visible");
  } catch {
    return true;
  }
};

// A small label above a control, shown after a short hover or right away on
// keyboard focus. The control keeps its own aria-label; this is
// the visible counterpart. Rendered into <body> so a transformed ancestor
// (the channel column slides in) can't throw off its fixed position.
export const Tooltip: React.FC<TooltipProps> = ({
  label,
  children,
  delay = TOOLTIP_DELAY,
  showOnTap = false,
}) => {
  const anchorRef = useRef<HTMLSpanElement>(null);
  const tooltipRef = useRef<HTMLSpanElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const tapped = useRef(false);
  const [position, setPosition] = useState<{ x: number; y: number } | null>(
    null
  );

  const show = () => {
    clearTimeout(timer.current);
    const rect = anchorRef.current?.getBoundingClientRect();
    if (rect) setPosition({ x: rect.left + rect.width / 2, y: rect.top });
  };
  const hide = () => {
    clearTimeout(timer.current);
    setPosition(null);
  };

  useEffect(() => () => clearTimeout(timer.current), []);

  // A long label near a side of a phone would run off the screen
  useLayoutEffect(() => {
    const tooltip = tooltipRef.current;
    if (!position || !tooltip) return;
    const half = tooltip.offsetWidth / 2;
    const max = window.innerWidth - half - EDGE_MARGIN;
    const x = Math.max(Math.min(position.x, max), half + EDGE_MARGIN);
    tooltip.style.left = `${x}px`;
  }, [position]);

  useEffect(() => {
    if (!position) return;
    const hideOnKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") hide();
    };
    // A tap shown tooltip stays until a tap elsewhere
    const hideOnPointerOutside = (e: PointerEvent) => {
      if (!anchorRef.current?.contains(e.target as Node)) hide();
    };
    document.addEventListener("keydown", hideOnKey);
    document.addEventListener("pointerdown", hideOnPointerOutside);
    // A scroll would leave the tooltip behind its control
    window.addEventListener("scroll", hide, true);
    return () => {
      document.removeEventListener("keydown", hideOnKey);
      document.removeEventListener("pointerdown", hideOnPointerOutside);
      window.removeEventListener("scroll", hide, true);
    };
  }, [position]);

  return (
    <span
      ref={anchorRef}
      className="inline-flex"
      onMouseEnter={() => {
        clearTimeout(timer.current);
        timer.current = setTimeout(show, delay);
      }}
      onMouseLeave={hide}
      onPointerDown={(e) => {
        tapped.current = showOnTap && e.pointerType === "touch";
        if (!tapped.current) hide();
      }}
      onFocus={(e) => {
        if (isKeyboardFocus(e.target)) show();
      }}
      onBlur={hide}
      onClick={() => {
        if (!tapped.current) return hide();
        tapped.current = false;
        if (position) hide();
        else show();
      }}
    >
      {children}
      {position &&
        createPortal(
          <span
            ref={tooltipRef}
            role="tooltip"
            style={{ left: position.x, top: position.y - 6 }}
            className="fixed z-[10000] -translate-x-1/2 -translate-y-full pointer-events-none whitespace-nowrap rounded bg-gray-900 px-2 py-1 text-xs font-medium text-white shadow-md dark:text-gray-50"
          >
            {label}
          </span>,
          document.body
        )}
    </span>
  );
};
