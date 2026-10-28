import React from "react";
import { Link, useParams } from "react-router-dom";
import { Forward } from "lucide-react";
import { ForwardedMessage } from "../../types";
import { messagePath } from "../../lib/utils/messageLinks";
import { formatFullDateTime } from "../../lib/utils/dateFormatting";

export const FORWARD_UNAVAILABLE_TEXT = "Original message unavailable";

const channelLabel = (channel: { name: string; kind: string }) =>
  channel.kind === "direct_message" ? channel.name : `#${channel.name}`;

/**
 * The quoted original under a forwarded message (PCORE-222): its author,
 * channel, time and an excerpt, linking to it with the message link. The
 * server leaves the details out when the viewer can't read the original, and
 * then the card only says it is unavailable.
 */
export const ForwardedMessageCard: React.FC<{ forwarded: ForwardedMessage }> = ({
  forwarded,
}) => {
  const { organizationId } = useParams<{ organizationId?: string }>();

  if (!forwarded.available) {
    return (
      <div
        className="mt-1 border-l-4 border-gray-200 pl-3 py-1 text-sm italic text-gray-500"
        data-testid="forwarded-message"
      >
        {FORWARD_UNAVAILABLE_TEXT}
      </div>
    );
  }

  const body = (
    <>
      <span className="flex items-center gap-1 text-xs text-gray-500">
        <Forward className="w-3 h-3" aria-hidden="true" />
        <span>Forwarded from {channelLabel(forwarded.channel)}</span>
      </span>
      <span className="flex items-baseline gap-2 min-w-0">
        <span className="font-semibold text-sm text-gray-900 truncate">
          {forwarded.user.name}
        </span>
        <time
          dateTime={forwarded.created_at}
          className="text-xs text-gray-500 shrink-0"
        >
          {formatFullDateTime(forwarded.created_at)}
        </time>
      </span>
      <span className="block text-sm text-gray-700 whitespace-pre-wrap break-words [overflow-wrap:anywhere] line-clamp-4">
        {forwarded.excerpt}
      </span>
    </>
  );
  const className =
    "mt-1 flex flex-col gap-0.5 border-l-4 border-parletto-plum/40 pl-3 py-1 max-w-xl";

  if (!organizationId) {
    return (
      <div className={className} data-testid="forwarded-message">
        {body}
      </div>
    );
  }

  return (
    <Link
      to={messagePath(
        organizationId,
        forwarded.channel_id,
        forwarded.id,
        forwarded.thread_root_id
      )}
      className={`${className} rounded-r hover:bg-gray-50`}
      data-testid="forwarded-message"
    >
      {body}
    </Link>
  );
};
