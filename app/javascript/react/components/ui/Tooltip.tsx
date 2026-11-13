import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

interface TooltipProps {
  // What the wrapped control does, e.g. "Reply in thread"
  label: string;
  children: React.ReactNode;
  // How long the pointer rests on the control before the tooltip shows
  delay?: number;
}

// How long a hover takes to open a tooltip, in milliseconds
export const TOOLTIP_DELAY = 400;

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
// keyboard focus (PCORE-415). The control keeps its own aria-label; this is
// the visible counterpart. Rendered into <body> so a transformed ancestor
// (the channel column slides in) can't throw off its fixed position.
export const Tooltip: React.FC<TooltipProps> = ({
  label,
  children,
  delay = TOOLTIP_DELAY,
}) => {
  const anchorRef = useRef<HTMLSpanElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [position, setPosition] = useState<{ x: number; y: number } | null>(
    null
  );

  const show = () => {
    const rect = anchorRef.current?.getBoundingClientRect();
    if (rect) setPosition({ x: rect.left + rect.width / 2, y: rect.top });
  };
  const hide = () => {
    clearTimeout(timer.current);
    setPosition(null);
  };

  useEffect(() => () => clearTimeout(timer.current), []);

  useEffect(() => {
    if (!position) return;
    const hideOnKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") hide();
    };
    document.addEventListener("keydown", hideOnKey);
    // A scroll would leave the tooltip behind its control
    window.addEventListener("scroll", hide, true);
    return () => {
      document.removeEventListener("keydown", hideOnKey);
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
      onPointerDown={hide}
      onFocus={(e) => {
        if (isKeyboardFocus(e.target)) show();
      }}
      onBlur={hide}
      onClick={hide}
    >
      {children}
      {position &&
        createPortal(
          <span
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
