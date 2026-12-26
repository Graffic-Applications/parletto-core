import React from "react";

// A rule with a label in the middle. A separator, so the log's live region
// has nothing to read out when it appears; its name comes from aria-label
const DividerLine = ({
  label,
  className,
  ruleClassName,
  ...data
}: {
  label: string;
  className: string;
  ruleClassName: string;
} & { [dataAttribute: `data-${string}`]: boolean | number }) => (
  <div
    role="separator"
    aria-label={label}
    {...data}
    className={`flex items-center gap-2 px-4 py-1 text-xs font-medium ${className}`}
  >
    <span aria-hidden="true" className={`h-px flex-1 ${ruleClassName}`} />
    <span aria-hidden="true">{label}</span>
    <span aria-hidden="true" className={`h-px flex-1 ${ruleClassName}`} />
  </div>
);

// The line before the first unread message: "New messages" in a channel,
// "New replies" in a thread
export const UnreadDividerLine = ({ label }: { label: string }) => (
  <DividerLine
    label={label}
    data-unread-divider
    className="text-parletto-plum"
    ruleClassName="bg-parletto-plum/40"
  />
);

export const replyCountLabel = (count: number) =>
  count === 1 ? "1 reply" : `${count} replies`;

// The line under a thread's root: "1 reply" or "N replies". Gray, so it
// doesn't read as unread like the plum "New replies" line (PCORE-768)
export const ReplyCountDividerLine = ({ count }: { count: number }) => (
  <DividerLine
    label={replyCountLabel(count)}
    data-reply-count-divider={count}
    className="text-gray-500"
    ruleClassName="bg-gray-200"
  />
);
