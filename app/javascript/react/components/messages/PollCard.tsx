import React, { useCallback, useEffect, useState } from "react";
import { BarChart3, Check } from "lucide-react";
import { Poll } from "../../types";
import { pollsService } from "../../lib/services/polls";
import { handleApiError } from "../../lib/utils/errorHandling";
import { reportChannelNotFound } from "../../lib/utils/channelAccess";
import {
  NotificationData,
  useNotificationSubscription,
} from "../../contexts/NotificationsContext";

interface PollCardProps {
  poll: Poll;
  channelId: number;
}

/**
 * A single-choice poll. Clicking an option votes (or moves the vote there).
 * Counts update live from "poll_update" notifications.
 */
export const PollCard: React.FC<PollCardProps> = ({ poll: initialPoll, channelId }) => {
  const [poll, setPoll] = useState<Poll>(initialPoll);
  const [pendingOptionId, setPendingOptionId] = useState<number | null>(null);

  // A reloaded message brings a fresh poll
  useEffect(() => {
    setPoll(initialPoll);
  }, [initialPoll]);

  useNotificationSubscription(
    useCallback(
      (data: NotificationData) => {
        const update = data.poll as Poll | undefined;
        if (data.type === "poll_update" && update && update.id === initialPoll.id) {
          setPoll(update);
        }
      },
      [initialPoll.id]
    )
  );

  const vote = async (optionId: number) => {
    if (pendingOptionId !== null || optionId === poll.my_option_id) return;

    setPendingOptionId(optionId);
    try {
      const response = await pollsService.vote(channelId, poll.id, optionId);
      setPoll(response.poll);
    } catch (error) {
      if (
        !reportChannelNotFound(error, channelId, "That poll is no longer available.")
      ) {
        handleApiError(error, "Failed to record your vote. Please try again.");
      }
    } finally {
      setPendingOptionId(null);
    }
  };

  return (
    <div
      className="mt-1 max-w-md rounded-lg border border-gray-200 bg-white p-3"
      data-testid="poll-card"
    >
      <div className="flex items-start gap-2 mb-3">
        <BarChart3 className="w-4 h-4 mt-0.5 shrink-0 text-parletto-plum" aria-hidden />
        <p className="text-sm font-semibold text-gray-900 break-words [overflow-wrap:anywhere]">
          {poll.question}
        </p>
      </div>
      <ul className="flex flex-col gap-2">
        {poll.options.map((option) => {
          const isMine = option.id === poll.my_option_id;
          const percent =
            poll.total_votes > 0
              ? Math.round((option.votes_count / poll.total_votes) * 100)
              : 0;
          return (
            <li key={option.id}>
              <button
                type="button"
                onClick={() => vote(option.id)}
                disabled={pendingOptionId !== null}
                aria-pressed={isMine}
                className={`relative w-full overflow-hidden rounded-md border px-3 py-2 text-left text-sm transition-colors cursor-pointer disabled:cursor-wait ${
                  isMine
                    ? "border-parletto-plum"
                    : "border-gray-300 hover:border-parletto-plum"
                }`}
              >
                <span
                  className="absolute inset-y-0 left-0 bg-parletto-plum/10"
                  style={{ width: `${percent}%` }}
                  aria-hidden
                />
                <span className="relative flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 min-w-0 break-words [overflow-wrap:anywhere]">
                    {isMine && (
                      <Check className="w-3.5 h-3.5 shrink-0 text-parletto-plum" aria-label="Your vote" />
                    )}
                    {option.text}
                  </span>
                  <span className="shrink-0 text-xs text-gray-600">
                    {option.votes_count} · {percent}%
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-xs text-gray-500">
        {poll.total_votes} {poll.total_votes === 1 ? "vote" : "votes"}
        {poll.my_option_id === null ? " · Pick one to vote" : " · Click another option to change your vote"}
      </p>
    </div>
  );
};
