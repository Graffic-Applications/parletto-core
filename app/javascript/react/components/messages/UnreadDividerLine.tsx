import React from "react";

// The line before the first unread message: "New messages" in a channel,
// "New replies" in a thread. A separator, so the log's live region has
// nothing to read out when it appears; its name comes from aria-label
export const UnreadDividerLine = ({ label }: { label: string }) => (
  <div
    role="separator"
    aria-label={label}
    data-unread-divider
    className="flex items-center gap-2 px-4 py-1 text-xs font-medium text-parletto-plum"
  >
    <span aria-hidden="true" className="h-px flex-1 bg-parletto-plum/40" />
    <span aria-hidden="true">{label}</span>
    <span aria-hidden="true" className="h-px flex-1 bg-parletto-plum/40" />
  </div>
);
