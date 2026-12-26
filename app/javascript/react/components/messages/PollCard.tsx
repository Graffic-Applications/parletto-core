import React, { useCallback, useContext, useEffect, useState } from "react";
import { BarChart3, Check, Trophy } from "lucide-react";
import { Poll } from "../../types";
import { pollsService } from "../../lib/services/polls";
import { handleApiError } from "../../lib/utils/errorHandling";
import { ApiError } from "../../lib/api";
import { reportChannelNotFound } from "../../lib/utils/channelAccess";
import {
  NotificationData,
  useNotificationSubscription,
} from "../../contexts/NotificationsContext";
import { ChannelPreviewContext } from "../../contexts/ChannelPreviewContext";
import { formatLocaleDateTime } from "../../lib/utils/timeFormat";

interface PollCardProps {
  poll: Poll;
  channelId: number;
}

// setTimeout takes at most a signed 32-bit delay (about 24.8 days)
const MAX_TIMEOUT_MS = 2 ** 31 - 1;

const hasEnded = (poll: Poll) =>
  Boolean(poll.closed) ||
  (poll.closes_at != null && new Date(poll.closes_at).getTime() <= Date.now());

const formatCloseTime = (iso: string) =>
  formatLocaleDateTime(new Date(iso), { dateStyle: "medium", timeStyle: "short" });

/**
 * A single-choice poll. Clicking an option votes (or moves the vote there).
 * Counts update live from "poll_update" notifications. Once the poll has
 * closed (its duration ran out) it shows the final results and takes no votes.
 */
export const PollCard: React.FC<PollCardProps> = ({ poll: initialPoll, channelId }) => {
  const [poll, setPoll] = useState<Poll>(initialPoll);
  const [pendingOptionId, setPendingOptionId] = useState<number | null>(null);

  const [, setTick] = useState(0);

  // A reloaded message brings a fresh poll
  useEffect(() => {
    setPoll(initialPoll);
  }, [initialPoll]);

  const closed = hasEnded(poll);
  // Only members vote: a channel previewed before joining shows the counts
  const readOnly = useContext(ChannelPreviewContext);

  // Stop taking votes when the duration runs out, before the close arrives
  useEffect(() => {
    if (closed || !poll.closes_at) return;
    const delay = new Date(poll.closes_at).getTime() - Date.now();
    const timer = setTimeout(() => setTick((t) => t + 1), Math.min(Math.max(delay, 0), MAX_TIMEOUT_MS));
    return () => clearTimeout(timer);
  }, [closed, poll.closes_at]);

  const topVotes = Math.max(0, ...poll.options.map((option) => option.votes_count));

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
    if (closed || readOnly || pendingOptionId !== null || optionId === poll.my_option_id) return;

    setPendingOptionId(optionId);
    try {
      const response = await pollsService.vote(channelId, poll.id, optionId);
      setPoll(response.poll);
    } catch (error) {
      // A closed poll answers with its final state
      const latest = error instanceof ApiError && (error.data as { poll?: Poll } | null)?.poll;
      if (latest) setPoll(latest);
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
          const isWinner = closed && topVotes > 0 && option.votes_count === topVotes;
          const percent =
            poll.total_votes > 0
              ? Math.round((option.votes_count / poll.total_votes) * 100)
              : 0;
          return (
            <li key={option.id}>
              <button
                type="button"
                onClick={() => vote(option.id)}
                disabled={closed || readOnly || pendingOptionId !== null}
                aria-pressed={isMine}
                className={`relative w-full overflow-hidden rounded-md border px-3 py-2 text-left text-sm transition-colors ${
                  closed ? "cursor-default" : "cursor-pointer disabled:cursor-wait"
                } ${
                  isMine || isWinner
                    ? "border-parletto-plum"
                    : closed
                      ? "border-gray-300"
                      : "border-gray-300 hover:border-parletto-plum"
                } ${isWinner ? "font-semibold" : ""}`}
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
                    {isWinner && (
                      <Trophy className="w-3.5 h-3.5 shrink-0 text-parletto-plum" aria-label="Winner" />
                    )}
                    <span className="min-w-0">{option.text}</span>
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
        {closed && "Final results · "}
        {poll.total_votes} {poll.total_votes === 1 ? "vote" : "votes"}
        {!closed &&
          (poll.my_option_id === null ? " · Pick one to vote" : " · Click another option to change your vote")}
        {!closed && poll.closes_at && ` · Closes ${formatCloseTime(poll.closes_at)}`}
      </p>
    </div>
  );
};
