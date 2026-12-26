import React from "react";
import { Clock, X } from "lucide-react";
import { formatReminderTime } from "../../lib/utils/reminderPresets";

// "N scheduled messages" above a composer, the channel's or a thread's;
// opens the list of them
export const ScheduledCountBar: React.FC<{
  count: number;
  onOpen: () => void;
}> = ({ count, onOpen }) =>
  count > 0 ? (
    <button
      type="button"
      onClick={onOpen}
      className="w-full flex items-center gap-2 px-4 py-1.5 text-xs text-gray-600 bg-gray-50 border-b border-gray-200 hover:bg-gray-100 cursor-pointer text-left"
    >
      <Clock className="w-3.5 h-3.5 shrink-0" />
      {count === 1 ? "1 scheduled message" : `${count} scheduled messages`}
    </button>
  ) : null;

// The composer's send time from "Send later": tap to change it, × to send
// on the next send as usual
export const ScheduledForChip: React.FC<{
  at: Date;
  onChange: () => void;
  onClear: () => void;
}> = ({ at, onChange, onClear }) => (
  <div className="flex items-center gap-1 px-4 pt-2">
    <div className="inline-flex items-center rounded-full bg-gray-100 text-xs text-gray-700">
      <button
        type="button"
        onClick={onChange}
        className="flex items-center gap-1.5 pl-2.5 pr-1 py-1 rounded-l-full hover:bg-gray-200 cursor-pointer"
        title="Change the time"
      >
        <Clock className="w-3.5 h-3.5 shrink-0" />
        Scheduled for {formatReminderTime(at)}
      </button>
      <button
        type="button"
        onClick={onClear}
        className="p-1 pr-2 rounded-r-full hover:bg-gray-200 cursor-pointer"
        aria-label="Clear scheduled time"
        title="Send now instead"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  </div>
);
