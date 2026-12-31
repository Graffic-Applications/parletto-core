import React, { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { Button } from "../ui";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  PHONE_DIALOG_BODY,
} from "../ui/dialog";
import { SidebarRowMenu } from "../layout/SidebarRowMenu";
import { useMediaQuery } from "../../lib/hooks/useMediaQuery";
import {
  dateDividerLabel,
  fromDateInputValue,
  JUMP_TO_DATE_PRESETS,
  toDateInputValue,
} from "../../lib/utils/jumpToDate";

// Where a fullScreenOnPhone dialog fills the screen (below md): the menu
// opens as that dialog there instead of a popup under the divider
const FULL_SCREEN_DIALOG_QUERY = "(max-width: 767.98px)";

// A phone's finger gets 44px buttons; desktop keeps the small ones
const PHONE_TAP = "h-11 md:h-9";

interface JumpToDateDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // The day the date input starts on
  initial: Date;
  // A phone shows the menu's choices above the date
  withPresets: boolean;
  // A local midnight, or null for the newest message
  onJump: (date: Date | null) => void;
}

// "Jump to a specific date…", and on a phone the whole menu: full screen,
// with 44px choices and the date input above the keyboard
export const JumpToDateDialog: React.FC<JumpToDateDialogProps> = ({
  open,
  onOpenChange,
  initial,
  withPresets,
  onJump,
}) => {
  const [value, setValue] = useState(() => toDateInputValue(initial));
  const today = toDateInputValue(new Date());

  // initial is read as the dialog opens, not on every render
  useEffect(() => {
    if (open) setValue(toDateInputValue(initial));
  }, [open]);
  const date = fromDateInputValue(value);

  const jump = (target: Date | null) => {
    onOpenChange(false);
    onJump(target);
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    // Portalled, but React still bubbles the submit to the composer's form
    event.stopPropagation();
    if (date) jump(date);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm" fullScreenOnPhone>
        <form
          onSubmit={handleSubmit}
          className="flex flex-col gap-4 max-md:flex-1 max-md:min-h-0"
          data-jump-to-date-dialog
        >
          <DialogHeader>
            <DialogTitle>Jump to date</DialogTitle>
          </DialogHeader>
          <div className={`flex flex-col gap-4 ${PHONE_DIALOG_BODY}`}>
            {withPresets && (
              <ul className="flex flex-col -mx-2">
                {JUMP_TO_DATE_PRESETS.map((preset) => (
                  <li key={preset.label}>
                    <button
                      type="button"
                      onClick={() => jump(preset.date(new Date()))}
                      className="w-full min-h-11 px-2 text-left text-base md:text-sm text-gray-700 rounded hover:bg-gray-50 focus:bg-gray-50 focus:outline-none cursor-pointer"
                    >
                      {preset.label}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <label className="flex flex-col gap-1 text-sm text-gray-700">
              {withPresets ? "Or a specific date" : "Date"}
              <input
                type="date"
                value={value}
                max={today}
                onChange={(e) => setValue(e.target.value)}
                className="w-full min-w-0 border border-gray-300 rounded-md px-3 py-2 text-base md:text-sm"
                required
              />
            </label>
          </div>
          <div className="flex gap-2 justify-end">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className={PHONE_TAP}
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" className={PHONE_TAP} disabled={!date}>
              Jump
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
};

interface DateDividerProps {
  // The day of the messages below it
  date: Date;
  // A local midnight, or null for the newest message
  onJump: (date: Date | null) => void;
  // Floating at the top of the list (useStuckDateDivider): just the pill
  stuck?: boolean;
  // The "↑ N new messages" pill is over the top of the list: float under it
  belowTopPill?: boolean;
}

// The line above the first message of each day, as in Slack (PCORE-823):
// its label opens "Jump to date": Most recent, Today, Yesterday, Last
// week, Last month or a specific date. Not a separator, so the "New
// messages" line stays the log's only one. Sticky, as Slack's date pill
// (PCORE-926): the divider of the day at the top of the list floats there,
// under the hover toolbars and the list's pills, so you always see the day.
export const DateDivider: React.FC<DateDividerProps> = ({
  date,
  onJump,
  stuck = false,
  belowTopPill = false,
}) => {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);
  const [dialog, setDialog] = useState<"menu" | "date" | null>(null);
  // A click on the button while the menu is open first closes it on
  // mousedown; that click mustn't open it again
  const closedAt = useRef(0);
  const fullScreen = useMediaQuery(FULL_SCREEN_DIALOG_QUERY);
  const label = dateDividerLabel(date);

  const items = [
    ...JUMP_TO_DATE_PRESETS.map((preset) => ({
      label: preset.label,
      onSelect: () => onJump(preset.date(new Date())),
    })),
    { label: "Jump to a specific date…", onSelect: () => setDialog("date") },
  ];

  return (
    <div
      data-date-divider={toDateInputValue(date)}
      data-stuck={stuck || undefined}
      // Only the pill takes the pointer when floating, so the message under
      // the rest of the row still gets its hover
      className={`sticky z-[5] flex items-center px-4 py-1 ${
        belowTopPill ? "top-11" : "top-0"
      } ${stuck ? "pointer-events-none" : ""}`}
    >
      <span
        aria-hidden="true"
        className={`h-px flex-1 ${stuck ? "invisible" : "bg-gray-200"}`}
      />
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup={fullScreen ? "dialog" : "menu"}
        aria-expanded={!!menuAt || dialog !== null}
        title="Jump to date"
        className={`pointer-events-auto inline-flex shrink-0 items-center gap-1 rounded-full border border-gray-200 bg-white px-3 min-h-11 md:min-h-7 text-xs font-semibold text-gray-700 hover:bg-gray-50 cursor-pointer ${
          stuck ? "shadow-sm" : ""
        }`}
        onClick={() => {
          if (fullScreen) {
            setDialog("menu");
            return;
          }
          if (menuAt || Date.now() - closedAt.current < 300) return;
          const rect = buttonRef.current!.getBoundingClientRect();
          setMenuAt({ x: rect.left, y: rect.bottom + 4 });
        }}
      >
        {label}
        <ChevronDown aria-hidden="true" className="w-3 h-3 text-gray-500" />
      </button>
      <span
        aria-hidden="true"
        className={`h-px flex-1 ${stuck ? "invisible" : "bg-gray-200"}`}
      />
      {menuAt && (
        <SidebarRowMenu
          label="Jump to date"
          items={items}
          position={menuAt}
          onClose={(restoreFocus) => {
            setMenuAt(null);
            if (restoreFocus) buttonRef.current?.focus();
            else closedAt.current = Date.now();
          }}
        />
      )}
      <JumpToDateDialog
        open={dialog !== null}
        onOpenChange={(open) => setDialog(open ? (dialog ?? "date") : null)}
        initial={date}
        withPresets={dialog === "menu"}
        onJump={onJump}
      />
    </div>
  );
};
