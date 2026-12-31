import React from "react";
import { Message } from "../../types";
import { formatWeekdayDateTime } from "../../lib/utils/dateFormatting";
import { Tooltip } from "../ui/Tooltip";

/**
 * "(edited)" after a message's time, as in Slack: hovering, focusing or
 * (on a phone) tapping it tells when it was last edited, in the time
 * link's format. Just "Edited" when the time isn't known.
 */
export const EditedMarker: React.FC<{
  message: Pick<Message, "edited_at">;
  className?: string;
}> = ({ message, className }) => {
  const label = message.edited_at
    ? `Edited ${formatWeekdayDateTime(message.edited_at)}`
    : "Edited";

  return (
    <Tooltip label={label} showOnTap>
      <button
        type="button"
        className={`text-gray-400 cursor-default ${className ?? ""}`}
        aria-label={label}
        data-edited-marker
      >
        (edited)
      </button>
    </Tooltip>
  );
};
