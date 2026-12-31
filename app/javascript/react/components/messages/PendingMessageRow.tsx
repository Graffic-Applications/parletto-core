import React, { useState } from "react";
import { useAuth } from "../../contexts/AuthContext";
import { shownName } from "../../lib/utils/shownName";
import {
  discardPendingMessage,
  retryPendingMessage,
  type PendingMessage,
} from "../../lib/pendingMessages";

interface PendingMessageRowProps {
  pending: PendingMessage;
}

/**
 * A message sent from here that the server doesn't have yet (PCORE-874):
 * your name and avatar, what you wrote and "Sending…", or "Not sent · Tap to
 * retry" with Delete once it has given up. No hover bar or long-press sheet:
 * there is nothing to react to or reply to yet.
 */
export const PendingMessageRow: React.FC<PendingMessageRowProps> = ({
  pending,
}) => {
  const { user } = useAuth();
  const [photoFailed, setPhotoFailed] = useState(false);
  const failed = pending.status === "failed";
  const name = (user && shownName(user)) || "You";
  const photoUrl = !photoFailed ? user?.photo_url : undefined;

  return (
    <article
      aria-label={`${name}, ${failed ? "not sent" : "sending"}`}
      className="flex gap-3 px-4 pt-4 pb-4"
      data-pending-message={pending.status}
    >
      <div className="shrink-0" aria-hidden="true">
        <div className="w-9 h-9 rounded-full bg-parletto-plum flex items-center justify-center text-off-white font-semibold text-sm overflow-hidden">
          {photoUrl ? (
            <img
              src={photoUrl}
              alt=""
              className="w-full h-full object-cover"
              onError={() => setPhotoFailed(true)}
            />
          ) : (
            <span>{name.charAt(0).toUpperCase()}</span>
          )}
        </div>
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 mb-1">
          <strong className="text-gray-900 text-sm font-semibold max-sm:min-w-0 max-sm:truncate">
            {name}
          </strong>
        </div>
        <div className={`message-prose min-w-0 break-words [overflow-wrap:anywhere] ${failed ? "" : "opacity-60"}`}>
          {/* What you typed, from your own composer */}
          <div
            className="prose prose-sm max-w-none"
            dangerouslySetInnerHTML={{ __html: pending.content }}
          />
        </div>
        {failed ? (
          <div className="mt-1 flex items-center gap-4 text-xs">
            <button
              type="button"
              onClick={() => retryPendingMessage(pending.key)}
              className="text-error font-medium hover:underline cursor-pointer inline-flex items-center min-h-11 -my-3 md:min-h-0 md:my-0"
              data-pending-retry
            >
              Not sent · Tap to retry
            </button>
            <button
              type="button"
              onClick={() => discardPendingMessage(pending.key)}
              className="text-gray-500 hover:underline cursor-pointer inline-flex items-center min-h-11 -my-3 md:min-h-0 md:my-0"
              data-pending-delete
            >
              Delete
            </button>
          </div>
        ) : (
          <div className="mt-1 text-xs text-gray-500">
            Sending…
          </div>
        )}
      </div>
    </article>
  );
};

/** The conversation's pending messages, after its loaded ones */
export const PendingMessageRows: React.FC<{ pending: PendingMessage[] }> = ({
  pending,
}) =>
  pending.length === 0 ? null : (
    <div data-pending-messages>
      {pending.map((entry) => (
        <PendingMessageRow key={entry.key} pending={entry} />
      ))}
    </div>
  );
