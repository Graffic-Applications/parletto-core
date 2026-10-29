import React from "react";
import { Link, useParams } from "react-router-dom";
import { MessageSquareReply } from "lucide-react";
import { messagePath } from "../../lib/utils/messageLinks";

export const THREAD_BROADCAST_TEXT = "replied to a thread";

/**
 * The line over a thread reply sent with "Also send to #channel" (PCORE-230)
 * where it shows in the channel's timeline. It is the reply's message link,
 * which opens the thread on the reply.
 */
export const ThreadBroadcastLine: React.FC<{
  channelId: number;
  messageId: number;
  threadRootId: number;
}> = ({ channelId, messageId, threadRootId }) => {
  const { organizationId } = useParams<{ organizationId?: string }>();
  const content = (
    <>
      <MessageSquareReply className="w-3 h-3" aria-hidden="true" />
      <span>{THREAD_BROADCAST_TEXT}</span>
    </>
  );
  const className =
    "mb-1 inline-flex items-center gap-1 text-xs text-gray-500";

  if (!organizationId) {
    return (
      <span className={className} data-testid="thread-broadcast-line">
        {content}
      </span>
    );
  }

  return (
    <Link
      to={messagePath(organizationId, channelId, messageId, threadRootId)}
      className={`${className} hover:text-parletto-plum hover:underline`}
      data-testid="thread-broadcast-line"
    >
      {content}
    </Link>
  );
};
