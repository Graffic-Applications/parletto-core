import React from "react";
import { Link, useParams } from "react-router-dom";
import { Message } from "../../types";
import { formatWeekdayDateTime } from "../../lib/utils/dateFormatting";
import { messagePath } from "../../lib/utils/messageLinks";

/**
 * A message's time, as in Slack: a link to the message (the URL "Copy link"
 * copies, a reply's in its thread), which opens the channel at the message
 * and highlights it, with the full date and time on hover and as its name.
 * A plain time outside an organization's pages, where there is no link.
 */
export const MessageTimeLink: React.FC<{
  message: Pick<Message, "id" | "channel_id" | "thread_root_id" | "created_at">;
  className?: string;
  children: React.ReactNode;
  [data: `data-${string}`]: unknown;
}> = ({ message, className, children, ...data }) => {
  const { organizationId } = useParams<{ organizationId?: string }>();
  const full = formatWeekdayDateTime(message.created_at);
  const time = (
    <time
      dateTime={message.created_at}
      title={organizationId ? undefined : full}
      className={organizationId ? undefined : className}
      {...(organizationId ? {} : data)}
    >
      {children}
    </time>
  );
  if (!organizationId) return time;

  return (
    <Link
      to={messagePath(
        organizationId,
        message.channel_id,
        message.id,
        message.thread_root_id
      )}
      title={full}
      aria-label={full}
      className={`hover:underline ${className ?? ""}`}
      data-message-permalink
      {...data}
    >
      {time}
    </Link>
  );
};
