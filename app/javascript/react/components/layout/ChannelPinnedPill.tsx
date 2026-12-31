import React, { forwardRef, useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Pin, X } from "lucide-react";
import { useChannelPins } from "../../contexts/ChannelPinsContext";
import { PinnedMessagesList } from "../dialogs/PinnedMessagesDialog";

const FLYOUT_WIDTH = 360;

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-parletto-plum";

// The pill's label: "1 Pinned", "3 Pinned"
export const pinnedPillLabel = (count: number) => `${count} Pinned`;

export const PinnedPillLabel: React.FC<{ count: number }> = ({ count }) => (
  <>
    <Pin className="w-3.5 h-3.5 shrink-0 text-gray-500" aria-hidden />
    <span>{pinnedPillLabel(count)}</span>
  </>
);

interface ChannelPinnedPillProps {
  // A bottom sheet on a phone, a flyout under the pill on a computer
  phone?: boolean;
  className: string;
}

/**
 * "N Pinned" at the start of the bookmarks bar, as in Slack: opens the
 * channel's pinned messages, and choosing one jumps to it. Rendered only
 * while something is pinned.
 */
export const ChannelPinnedPill = forwardRef<HTMLButtonElement, ChannelPinnedPillProps>(
  ({ phone = false, className }, ref) => {
    const count = useChannelPins()?.pins.length ?? 0;
    const buttonRef = useRef<HTMLButtonElement | null>(null);
    const panelRef = useRef<HTMLDivElement>(null);
    const titleId = useId();
    // Where the flyout sits, fixed under the pill, or null while closed
    const [open, setOpen] = useState<{ top: number; left: number } | null>(null);

    const setRefs = (node: HTMLButtonElement | null) => {
      buttonRef.current = node;
      if (typeof ref === "function") ref(node);
      else if (ref) ref.current = node;
    };

    const close = useCallback((returnFocus: boolean) => {
      setOpen(null);
      if (returnFocus) buttonRef.current?.focus();
    }, []);

    const toggle = () => {
      if (open) {
        setOpen(null);
        return;
      }
      const rect = buttonRef.current?.getBoundingClientRect();
      setOpen({
        top: (rect?.bottom ?? 0) + 4,
        left: Math.max(
          8,
          Math.min(
            rect?.left ?? 0,
            document.documentElement.clientWidth - FLYOUT_WIDTH - 8,
          ),
        ),
      });
    };

    // Unpinning the last one closes it with the pill
    useEffect(() => {
      if (count === 0 && open) setOpen(null);
    }, [count, open]);

    useEffect(() => {
      if (!open) return;
      panelRef.current?.focus();
      const onMouseDown = (event: MouseEvent) => {
        const target = event.target as Node;
        if (!panelRef.current?.contains(target) && !buttonRef.current?.contains(target))
          close(false);
      };
      // Escape closes it, and only it: not also the channel's Esc-marks-read
      const onKeyDown = (event: KeyboardEvent) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        close(true);
      };
      const onResize = () => {
        if (!phone) close(false);
      };
      document.addEventListener("mousedown", onMouseDown);
      document.addEventListener("keydown", onKeyDown, true);
      window.addEventListener("resize", onResize);
      return () => {
        document.removeEventListener("mousedown", onMouseDown);
        document.removeEventListener("keydown", onKeyDown, true);
        window.removeEventListener("resize", onResize);
      };
    }, [open, close, phone]);

    if (count === 0) return null;

    const label = `${count} pinned ${count === 1 ? "message" : "messages"}`;
    const list = (
      <PinnedMessagesList
        onOpen={() => close(false)}
        renderSummary={(summary) => (
          <div className="flex items-center justify-between gap-2 px-4 pt-3 pb-2 border-b border-gray-200">
            <div className="min-w-0">
              <h3 id={titleId} className="text-base font-semibold text-gray-900">
                Pinned messages
              </h3>
              <p className="text-xs text-gray-500 truncate">{summary}</p>
            </div>
            <button
              type="button"
              onClick={() => close(true)}
              aria-label="Close"
              className={`${phone ? "p-3 -mr-3" : "p-1.5 -mr-1.5"} rounded text-gray-400 hover:text-gray-600 ${FOCUS_RING}`}
            >
              <X className={phone ? "w-5 h-5" : "w-4 h-4"} />
            </button>
          </div>
        )}
        embedded
      />
    );

    return (
      <>
        <button
          ref={setRefs}
          type="button"
          aria-label={label}
          aria-haspopup="dialog"
          aria-expanded={!!open}
          onClick={toggle}
          data-testid="channel-pinned-pill"
          className={`${className} shrink-0 text-gray-700 hover:text-parletto-plum hover:bg-gray-100 ${
            open ? "bg-gray-100" : ""
          } ${FOCUS_RING}`}
        >
          <PinnedPillLabel count={count} />
        </button>
        {open &&
          createPortal(
            phone ? (
              <>
                <div
                  className="fixed inset-0 bg-black/50 z-50"
                  onClick={() => close(false)}
                />
                <div
                  ref={panelRef}
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby={titleId}
                  tabIndex={-1}
                  data-testid="pinned-messages-flyout"
                  className="fixed bottom-0 left-0 right-0 bg-white rounded-t-2xl shadow-2xl z-60 max-h-[70vh] pb-safe flex flex-col outline-none"
                >
                  <div className="flex justify-center pt-3">
                    <div className="w-12 h-1 bg-gray-300 rounded-full" />
                  </div>
                  <div className="flex-1 min-h-0 overflow-y-auto [&>ul]:px-3">
                    {list}
                  </div>
                </div>
              </>
            ) : (
              <div
                ref={panelRef}
                role="dialog"
                aria-labelledby={titleId}
                tabIndex={-1}
                data-testid="pinned-messages-flyout"
                style={{ top: open.top, left: open.left, width: FLYOUT_WIDTH }}
                className="fixed bg-white rounded-md shadow-lg z-50 border border-gray-200 max-h-[60vh] flex flex-col outline-none"
              >
                <div className="flex-1 min-h-0 overflow-y-auto [&>ul]:px-3 [&>ul]:pb-1">
                  {list}
                </div>
              </div>
            ),
            document.body,
          )}
      </>
    );
  },
);
ChannelPinnedPill.displayName = "ChannelPinnedPill";
