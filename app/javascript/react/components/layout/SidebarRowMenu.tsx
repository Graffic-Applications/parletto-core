import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check } from "lucide-react";

export interface SidebarRowMenuItem {
  label: string;
  icon?: React.ComponentType<{ className?: string }>;
  onSelect: () => void;
  // Destructive, e.g. Delete message: shown in red
  danger?: boolean;
  // Items in a group sit under its heading, e.g. a section's "Sort"
  group?: string;
  // A choice of the group, with a check mark on the chosen one
  checked?: boolean;
}

// Every kind of item the arrow keys move between
const ITEM_SELECTOR = "[role='menuitem'], [role='menuitemradio']";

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

// Runs of items with the same group, in order
const groupItems = (items: SidebarRowMenuItem[]) =>
  items.reduce<{ group?: string; items: SidebarRowMenuItem[] }[]>((runs, item) => {
    const last = runs[runs.length - 1];
    if (last && last.group === item.group) {
      last.items.push(item);
    } else {
      runs.push({ group: item.group, items: [item] });
    }
    return runs;
  }, []);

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
    menuRef.current?.querySelector<HTMLButtonElement>(ITEM_SELECTOR)?.focus();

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
          menuRef.current?.querySelectorAll<HTMLButtonElement>(ITEM_SELECTOR) ?? []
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

  const renderItem = (item: SidebarRowMenuItem) => {
    const Icon = item.icon;
    const radio = item.checked !== undefined;
    return (
      <button
        key={item.label}
        type="button"
        role={radio ? "menuitemradio" : "menuitem"}
        aria-checked={radio ? item.checked : undefined}
        onClick={() => {
          item.onSelect();
          onClose(true);
        }}
        className={`w-full flex items-center gap-3 px-3 py-2 min-h-11 md:min-h-0 text-sm hover:bg-gray-50 focus:bg-gray-50 focus:outline-none ${
          item.danger ? "text-error" : "text-gray-700"
        }`}
      >
        {radio ? (
          // The check stands where an item's icon does
          <span className="w-4 h-4 shrink-0 text-parletto-plum">
            {item.checked && <Check className="w-4 h-4" aria-hidden="true" />}
          </span>
        ) : (
          Icon && (
            <Icon
              className={`w-4 h-4 ${item.danger ? "text-error" : "text-gray-500"}`}
            />
          )
        )}
        {item.label}
      </button>
    );
  };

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
      {/* A line between runs of items, a group under its heading */}
      {groupItems(items).map((run, index) => (
        <div
          key={run.group ?? `items-${index}`}
          role={run.group ? "group" : undefined}
          aria-label={run.group}
          className={index > 0 ? "mt-1 pt-1 border-t border-gray-100" : undefined}
        >
          {run.group && (
            <div aria-hidden="true" className="px-3 pt-1.5 pb-1 text-xs font-semibold text-gray-500">
              {run.group}
            </div>
          )}
          {run.items.map(renderItem)}
        </div>
      ))}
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
