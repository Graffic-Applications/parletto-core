import React, { useContext } from "react";
import { X } from "lucide-react";
import { UnresolvedMentionsPlaceContext } from "../../contexts/UnresolvedMentionsPlaceContext";
import {
  dismissUnresolvedMentions,
  unresolvedMentionsText,
  useUnresolvedMentions,
} from "../../lib/unresolvedMentions";

/**
 * Under the sender's own message, only for them: the people its mentions
 * named who aren't in the channel and won't be notified, as Slack's
 * not-in-channel notice (PCORE-917). Muted italic, like
 * ThreadBroadcastLine. Lined up with the message's text.
 */
export const UnresolvedMentionsNotice: React.FC<{ messageId: number }> = ({
  messageId,
}) => {
  const users = useUnresolvedMentions(messageId);
  const place = useContext(UnresolvedMentionsPlaceContext);
  if (!users) return null;

  return (
    <div
      className="-mt-2 pb-2 pl-16 pr-4 flex items-start gap-1 text-xs italic text-gray-500"
      role="status"
      data-testid="unresolved-mentions-notice"
    >
      <span className="min-w-0">{unresolvedMentionsText(users, place)}</span>
      <button
        type="button"
        className="shrink-0 rounded p-0.5 not-italic hover:text-gray-700 hover:bg-gray-100"
        aria-label="Dismiss"
        onClick={() => dismissUnresolvedMentions(messageId)}
      >
        <X className="w-3 h-3" aria-hidden="true" />
      </button>
    </div>
  );
};
