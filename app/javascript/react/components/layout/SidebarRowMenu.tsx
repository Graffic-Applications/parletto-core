import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

export interface SidebarRowMenuItem {
  label: string;
  icon?: React.ComponentType<{ className?: string }>;
  onSelect: () => void;
  // Destructive, e.g. Delete message: shown in red
  danger?: boolean;
}

interface SidebarRowMenuProps {
  // Accessible name of the menu, e.g. "general options"
  label: string;
  items: SidebarRowMenuItem[];
  // Where the right click or long press happened, in viewport pixels
  position: { x: number; y: number };
  // restoreFocus: put focus back on the row (Escape or an item chosen)
  onClose: (restoreFocus: boolean) => void;
}

// Keeps the menu this far from the viewport edges
const EDGE = 8;

// The menu a sidebar row opens on right click or long press.
// Rendered into <body>: the sidebar is transformed while it slides, which
// would make a fixed element inside it position relative to the sidebar.
export const SidebarRowMenu: React.FC<SidebarRowMenuProps> = ({
  label,
  items,
  position,
  onClose,
}) => {
  const menuRef = useRef<HTMLDivElement>(null);
  const [style, setStyle] = useState<React.CSSProperties>({
    left: position.x,
    top: position.y,
  });
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Keep the whole menu on screen, e.g. a long press near the bottom of a
  // phone. Its items don't wrap, so near the right edge it moves left rather
  // than narrowing (a Threads row's "…", PCORE-871)
  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!menu) return;
    const { width, height } = menu.getBoundingClientRect();
    setStyle({
      left: Math.max(EDGE, Math.min(position.x, window.innerWidth - width - EDGE)),
      top: Math.max(EDGE, Math.min(position.y, window.innerHeight - height - EDGE)),
    });
  }, [position.x, position.y]);

  useEffect(() => {
    menuRef.current?.querySelector<HTMLButtonElement>("[role='menuitem']")?.focus();

    const isOutside = (e: Event) =>
      !menuRef.current?.contains(e.target as Node | null);
    const closeOnOutside = (e: Event) => {
      if (isOutside(e)) onCloseRef.current(false);
    };
    const closeOnKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onCloseRef.current(true);
      } else if (e.key === "Tab") {
        onCloseRef.current(false);
      } else if (["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) {
        // Tab closes the menu, so the arrow keys move between its items
        const items = Array.from(
          menuRef.current?.querySelectorAll<HTMLButtonElement>("[role='menuitem']") ?? []
        );
        if (items.length === 0) return;
        e.preventDefault();
        const current = items.indexOf(document.activeElement as HTMLButtonElement);
        const next =
          e.key === "Home"
            ? 0
            : e.key === "End"
              ? items.length - 1
              : (current + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
        items[next].focus();
      }
    };
    const close = () => onCloseRef.current(false);

    document.addEventListener("mousedown", closeOnOutside, true);
    document.addEventListener("touchstart", closeOnOutside, true);
    document.addEventListener("keydown", closeOnKey, true);
    // A scroll would leave the menu behind its row
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("mousedown", closeOnOutside, true);
      document.removeEventListener("touchstart", closeOnOutside, true);
      document.removeEventListener("keydown", closeOnKey, true);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, []);

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      aria-label={label}
      data-sidebar-row-menu
      style={style}
      className="fixed z-50 min-w-48 py-1 bg-white border border-gray-200 rounded-lg shadow-lg whitespace-nowrap"
      onContextMenu={(e) => e.preventDefault()}
    >
      {items.map((item) => {
        const Icon = item.icon;
        return (
          <button
            key={item.label}
            type="button"
            role="menuitem"
            onClick={() => {
              item.onSelect();
              onClose(true);
            }}
            className={`w-full flex items-center gap-3 px-3 py-2 min-h-11 md:min-h-0 text-sm hover:bg-gray-50 focus:bg-gray-50 focus:outline-none ${
              item.danger ? "text-error" : "text-gray-700"
            }`}
          >
            {Icon && (
              <Icon
                className={`w-4 h-4 ${item.danger ? "text-error" : "text-gray-500"}`}
              />
            )}
            {item.label}
          </button>
        );
      })}
    </div>,
    document.body
  );
};

interface SidebarMenuButtonProps {
  // Accessible name of the button and its menu, e.g. "Channel options"
  label: string;
  items: SidebarRowMenuItem[];
  children: React.ReactNode;
  className?: string;
  // Where the menu opens: below the button, or beside it (the desktop rail)
  side?: "below" | "right";
}

// A button in a sidebar section's header that opens the same menu as a row,
// below itself
export const SidebarMenuButton: React.FC<SidebarMenuButtonProps> = ({
  label,
  items,
  children,
  className,
  side = "below",
}) => {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);
  // A click on the button while the menu is open first closes it on
  // mousedown; that click mustn't open it again
  const closedAt = useRef(0);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={!!menuAt}
        className={
          className ??
          "inline-flex items-center justify-center min-h-11 min-w-11 -my-1.5 md:min-h-0 md:min-w-0 md:my-0 text-gray-400 hover:text-parletto-plum hover:bg-gray-50 rounded px-1.5 py-1 cursor-pointer"
        }
        onClick={() => {
          if (menuAt || Date.now() - closedAt.current < 300) return;
          const rect = buttonRef.current!.getBoundingClientRect();
          setMenuAt(
            side === "right"
              ? { x: rect.right + 8, y: rect.top }
              : { x: rect.left, y: rect.bottom }
          );
        }}
      >
        {children}
      </button>
      {menuAt && (
        <SidebarRowMenu
          label={label}
          items={items}
          position={menuAt}
          onClose={(restoreFocus) => {
            setMenuAt(null);
            // Only a close by a mousedown outside can be the button's own click
            if (restoreFocus) buttonRef.current?.focus();
            else closedAt.current = Date.now();
          }}
        />
      )}
    </>
  );
};
