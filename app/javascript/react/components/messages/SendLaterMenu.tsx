import React, {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { addHours, startOfHour } from "date-fns";
import { Button } from "../ui";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../ui/dialog";
import {
  fromDateTimeLocal,
  SEND_LATER_PRESETS,
  toDateTimeLocal,
} from "../../lib/utils/sendLaterPresets";

interface SendLaterMenuProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // The time the composer's message is set to go out, if one is set
  at?: Date | null;
  // Sets the composer's send time; the message goes on the next send
  onPick: (at: Date) => void;
}

// A phone's finger gets 44px buttons; desktop keeps the small ones
export const PHONE_TAP = "h-11 md:h-9";

// Viewport offsets of the fixed menu, in px
type MenuPosition = { bottom: number; right: number };

// The send icon (lucide send-horizontal) with a small clock in its bottom
// right corner, so Send later doesn't look like the send button next to it.
// The arrow is masked out around the clock, which keeps a gap on any
// background (hover, armed, dark theme).
export const SendLaterIcon: React.FC<{ className?: string }> = ({
  className,
}) => {
  const maskId = `send-later-mask-${useId().replace(/[^\w-]/g, "")}`;
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
      data-icon="send-later"
    >
      <mask id={maskId}>
        <rect width="24" height="24" fill="white" stroke="none" />
        <circle cx="18" cy="18" r="7" fill="black" stroke="none" />
      </mask>
      {/* Scaled to 0.8, with the stroke widened to match the clock's */}
      <g mask={`url(#${maskId})`}>
        <g transform="scale(0.8)" strokeWidth="2.5">
          <path d="M3.714 3.048a.498.498 0 0 0-.683.627l2.843 7.627a2 2 0 0 1 0 1.396l-2.842 7.627a.498.498 0 0 0 .682.627l18-8.5a.5.5 0 0 0 0-.904z" />
          <path d="M6 12h16" />
        </g>
      </g>
      <circle cx="18" cy="18" r="5" />
      <path d="M18 15.5V18l1.5 1" />
    </svg>
  );
};

// "Send later" next to the composer: in 1 hour, tomorrow at
// 9 AM, or a custom date and time, all in the browser's time zone. Picking
// one only sets the composer's send time; the message is scheduled when it is
// sent. On a phone a long press on the send button opens the same menu.
//
// The button sits in the editor's toolbar row, which clips what
// overflows it, so the menu is portalled to the body and placed above the
// button. The channel column's transform would offset a fixed menu inside it.
export const SendLaterMenu: React.FC<SendLaterMenuProps> = ({
  open,
  onOpenChange,
  at,
  onPick,
}) => {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<MenuPosition | null>(null);
  const [customOpen, setCustomOpen] = useState(false);
  const [customValue, setCustomValue] = useState("");

  // Close when clicking outside the menu or pressing Escape
  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node;
      if (
        !buttonRef.current?.contains(target) &&
        !menuRef.current?.contains(target)
      )
        onOpenChange(false);
    };
    // Escape is handled here, so an open thread stays open, and focus goes
    // back to the send later button
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      onOpenChange(false);
      buttonRef.current?.focus();
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("touchstart", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("touchstart", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, onOpenChange]);

  // Above the button, right-aligned with it and kept inside the viewport
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const rect = buttonRef.current?.getBoundingClientRect();
      if (!rect) return;
      const { clientWidth, clientHeight } = document.documentElement;
      setPosition({
        bottom: clientHeight - rect.top + 8,
        right: Math.max(8, clientWidth - rect.right),
      });
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [open]);

  const openCustom = () => {
    onOpenChange(false);
    // The time already set, else the next whole hour after an hour from now
    setCustomValue(
      toDateTimeLocal(at ?? startOfHour(addHours(new Date(), 2))),
    );
    setCustomOpen(true);
  };

  const customAt = fromDateTimeLocal(customValue);
  const customInFuture = !!customAt && customAt.getTime() > Date.now();

  const handleCustomSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    // The dialog is portalled, but React still bubbles this submit to the
    // composer's form, which would send the message now
    event.stopPropagation();
    if (!customAt || !customInFuture) return;
    setCustomOpen(false);
    onPick(customAt);
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => onOpenChange(!open)}
        className="composer-action-button"
        data-armed={at ? "true" : undefined}
        aria-label="Send later"
        title="Send later"
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <SendLaterIcon className="w-5 h-5" />
      </button>
      {open &&
        position &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            aria-label="Send later"
            style={position}
            className="fixed z-50 w-48 whitespace-nowrap bg-white rounded-md shadow-lg border border-gray-200 py-1"
          >
            <div className="px-3 py-1.5 text-xs font-semibold text-gray-500">
              Send later
            </div>
            {SEND_LATER_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                role="menuitem"
                onClick={() => {
                  onOpenChange(false);
                  onPick(preset.at(new Date()));
                }}
                className="block w-full text-left px-3 py-3 md:py-2 text-sm text-gray-700 hover:bg-gray-100 cursor-pointer"
              >
                {preset.label}
              </button>
            ))}
            <button
              type="button"
              role="menuitem"
              onClick={openCustom}
              className="block w-full text-left px-3 py-3 md:py-2 text-sm text-gray-700 hover:bg-gray-100 cursor-pointer"
            >
              Custom time…
            </button>
          </div>,
          document.body,
        )}
      <Dialog open={customOpen} onOpenChange={setCustomOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Send later</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCustomSubmit} className="flex flex-col gap-4">
            <label className="flex flex-col gap-1 text-sm text-gray-700">
              Date and time
              <input
                type="datetime-local"
                value={customValue}
                min={toDateTimeLocal(new Date())}
                onChange={(e) => setCustomValue(e.target.value)}
                className="border border-gray-300 rounded-md px-3 py-2"
                required
              />
            </label>
            {customAt && !customInFuture && (
              <p className="text-sm text-error">Pick a time in the future.</p>
            )}
            <div className="flex gap-2 justify-end">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className={PHONE_TAP}
                onClick={() => setCustomOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                className={PHONE_TAP}
                disabled={!customInFuture}
              >
                Set time
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
};
