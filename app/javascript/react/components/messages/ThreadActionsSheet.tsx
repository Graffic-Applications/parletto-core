import React, { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { useCloseOnBack } from "../../lib/hooks/useCloseOnBack";
import { BACKDROP_CLICK_GUARD_MS } from "./MessageBottomSheet";
import type { SidebarRowMenuItem } from "../layout/SidebarRowMenu";

const ANIMATION_MS = 300;

const rowClass =
  "flex items-center gap-3 w-full min-h-12 px-4 py-3 text-left text-gray-900 hover:bg-gray-50 active:bg-gray-100 transition-colors";

interface ThreadActionsSheetProps {
  open: boolean;
  /** Names the thread, e.g. "Thread in #general" */
  title: string;
  /** The row menu's items, chosen here with a tap */
  items: SidebarRowMenuItem[];
  onClose: () => void;
}

/**
 * A long press on a Threads row (or its "…"), on a phone, as in Slack:
 * the same actions as the row's menu on a wider screen, full width with a
 * Close, as ChannelActionsSheet is for a sidebar row (PCORE-871).
 */
export const ThreadActionsSheet: React.FC<ThreadActionsSheetProps> = ({
  open,
  title,
  items,
  onClose,
}) => {
  // Mounted while it slides away
  const [mounted, setMounted] = useState(open);
  const [isAnimating, setIsAnimating] = useState(false);
  const sheetRef = useRef<HTMLDivElement>(null);
  const openedAtRef = useRef(0);
  const titleId = useId();

  useCloseOnBack(open, onClose);

  // Open: show it and slide it in. Closed: slide it out, then unmount.
  useEffect(() => {
    if (open) {
      setMounted(true);
      openedAtRef.current = Date.now();
      const timer = setTimeout(() => setIsAnimating(true), 10);
      return () => clearTimeout(timer);
    }
    setIsAnimating(false);
    const timer = setTimeout(() => setMounted(false), ANIMATION_MS);
    return () => clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (mounted) sheetRef.current?.focus();
  }, [mounted]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [open, onClose]);

  if (!mounted) return null;

  const slidIn = isAnimating && open;

  return createPortal(
    <>
      <div
        className="fixed inset-0 bg-black/50 z-50 transition-opacity duration-300"
        style={{ opacity: slidIn ? 1 : 0 }}
        onClick={() => {
          // Not the click that follows the opening long press
          if (Date.now() - openedAtRef.current < BACKDROP_CLICK_GUARD_MS) return;
          onClose();
        }}
      />
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        data-thread-actions
        className="fixed bottom-0 left-0 right-0 bg-white rounded-t-2xl shadow-2xl z-60 max-h-[85vh] pb-safe flex flex-col outline-none transition-transform duration-300 ease-out"
        style={{ transform: slidIn ? "translateY(0)" : "translateY(100%)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-center pt-3 pb-2">
          <div className="w-12 h-1 bg-gray-300 rounded-full" />
        </div>
        <div className="flex items-center justify-between gap-2 px-4 pb-2 border-b border-gray-200">
          <h3 id={titleId} className="min-w-0 truncate text-base font-semibold text-gray-900">
            {title}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="flex items-center justify-center min-h-11 min-w-11 -mr-3 text-gray-400 hover:text-gray-600"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="overflow-y-auto flex-1 py-1">
          {items.map(({ icon: Icon, label, onSelect }) => (
            <button
              key={label}
              type="button"
              onClick={() => {
                onClose();
                onSelect();
              }}
              className={rowClass}
            >
              {Icon && <Icon className="w-5 h-5 shrink-0" />}
              <span className="text-base">{label}</span>
            </button>
          ))}
        </div>
      </div>
    </>,
    document.body
  );
};
