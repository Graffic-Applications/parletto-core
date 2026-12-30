import React, { useEffect, useState } from "react";
import { Button } from "../ui";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  PHONE_DIALOG_BODY,
} from "../ui/dialog";
import {
  fromDateTimeLocal,
  toDateTimeLocal,
} from "../../lib/utils/sendLaterPresets";

// A phone's finger gets 44px buttons; desktop keeps the small ones
const PHONE_TAP = "h-11 md:h-9";

interface CustomTimeDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // "Send later" or "Remind me"
  title: string;
  // Where the date and time start when the dialog opens
  initial: Date;
  // The latest time it takes, e.g. a reminder's week
  max?: Date;
  // "within a week", after "Pick a time"
  maxDescription?: string;
  onPick: (at: Date) => void;
  fullScreenOnPhone?: boolean;
  // Fields above the time, e.g. /remind's text
  children?: React.ReactNode;
  // The submit button, "Set time" by default
  submitText?: string;
  // Submit stays off while the fields above aren't ready
  canSubmit?: boolean;
}

// "Custom time…" from Send later or Remind me: a date and time in the
// browser's time zone, in the future and, with max, no later than that.
export const CustomTimeDialog: React.FC<CustomTimeDialogProps> = ({
  open,
  onOpenChange,
  title,
  initial,
  max,
  maxDescription,
  onPick,
  fullScreenOnPhone = false,
  children,
  submitText = "Set time",
  canSubmit = true,
}) => {
  const [value, setValue] = useState("");

  // initial is read as the dialog opens, not on every render
  useEffect(() => {
    if (open) setValue(toDateTimeLocal(initial));
  }, [open]);

  const at = fromDateTimeLocal(value);
  const inFuture = !!at && at.getTime() > Date.now();
  const inRange = inFuture && (!max || at.getTime() <= max.getTime());

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    // The dialog is portalled, but React still bubbles this submit to the
    // form it sits in, e.g. the composer's, which would send the message now
    event.stopPropagation();
    if (!at || !inRange || !canSubmit) return;
    onOpenChange(false);
    onPick(at);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm" fullScreenOnPhone={fullScreenOnPhone}>
        <form
          onSubmit={handleSubmit}
          className="flex flex-col gap-4 max-md:flex-1 max-md:min-h-0"
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
          </DialogHeader>
          <div
            className={`flex flex-col gap-4 ${fullScreenOnPhone ? PHONE_DIALOG_BODY : ""}`}
          >
            {children}
            <label className="flex flex-col gap-1 text-sm text-gray-700">
              Date and time
              <input
                type="datetime-local"
                value={value}
                min={toDateTimeLocal(new Date())}
                max={max ? toDateTimeLocal(max) : undefined}
                onChange={(e) => setValue(e.target.value)}
                className="border border-gray-300 rounded-md px-3 py-2"
                required
              />
            </label>
            {at && !inFuture && (
              <p className="text-sm text-error">Pick a time in the future.</p>
            )}
            {at && inFuture && !inRange && (
              <p className="text-sm text-error">
                Pick a time {maxDescription ?? "earlier"}.
              </p>
            )}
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
            <Button
              type="submit"
              size="sm"
              className={PHONE_TAP}
              disabled={!inRange || !canSubmit}
            >
              {submitText}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
};
