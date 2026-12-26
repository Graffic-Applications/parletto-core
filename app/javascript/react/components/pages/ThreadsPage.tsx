import React, { useRef } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { AtSign, Hash, Lock, MessagesSquare } from "lucide-react";
import { useOrganization } from "../../contexts/OrganizationContext";
import { threadsService, ThreadSummary } from "../../lib/services/threads";
import { useThreadActivity } from "../../lib/hooks/useThreadsUnread";
import { useRestoredScroll } from "../../lib/hooks/useRestoredScroll";
import { messagePath } from "../../lib/utils/messageLinks";
import { formatRelativeTime } from "../../lib/utils/dateFormatting";
import { LoadingSpinner } from "../ui";
import { PullToRefresh } from "../ui/PullToRefresh";
import { refreshScreen } from "../layout/ForegroundRefresher";
import BackButton from "../ui/BackButton";
import ChannelName from "../ui/ChannelName";

export const THREADS_EMPTY =
  "No threads yet. Threads you start or reply to show up here, those with new replies first.";

const channelLabel = (channel: ThreadSummary["channel"]) =>
  channel.kind === "direct_message" ? channel.name : `#${channel.name}`;

const ChannelIcon: React.FC<{ channel: ThreadSummary["channel"] }> = ({
  channel,
}) => {
  const Icon =
    channel.kind === "direct_message"
      ? AtSign
      : channel.kind === "private_channel"
        ? Lock
        : Hash;
  return (
    <Icon className="w-3.5 h-3.5 text-gray-400 shrink-0" aria-hidden="true" />
  );
};

const newRepliesLabel = (count: number) =>
  `${count} new ${count === 1 ? "reply" : "replies"}`;

/**
 * Threads: every thread the user started or replied to, in
 * channels and DMs they are still in, those with new replies first (marked
 * "New"), then newest reply first. A row opens the thread on its first new
 * reply, or its newest; the thread panel marks it read, which clears
 * "N new replies" here and on the parent in the channel. The list is fetched
 * again on every thread reply or read from the cable. Back from a thread
 * lands on the same rows.
 */
export const ThreadsPage: React.FC = () => {
  const { currentOrganization } = useOrganization();
  const organizationId = currentOrganization?.id;
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const {
    data,
    isLoading,
    isError,
    refetch,
    hasNextPage,
    fetchNextPage,
    isFetchingNextPage,
  } = useInfiniteQuery({
    queryKey: ["threads", organizationId],
    queryFn: ({ pageParam }) => threadsService.list(pageParam),
    initialPageParam: 1,
    getNextPageParam: (lastPage) =>
      lastPage.has_more ? lastPage.page + 1 : undefined,
    enabled: !!organizationId,
  });

  useThreadActivity(() => {
    refetch();
  });

  // A thread can move up to an earlier page between fetches
  const seen = new Set<number>();
  const threads = (data?.pages ?? [])
    .flatMap((page) => page.threads)
    .filter(({ id }) => !seen.has(id) && !!seen.add(id));
  const base = `/organizations/${organizationId}`;
  const listRef = useRef<HTMLDivElement>(null);
  useRestoredScroll(listRef, threads.length > 0);

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      <div className="p-6 border-b border-gray-200 bg-white">
        <div className="flex flex-row items-center gap-2">
          <BackButton onBack={() => navigate(organizationId ? base : "/")} />
          <ChannelName
            icon={<MessagesSquare className="w-4 h-4" />}
            text="Threads"
          />
        </div>
      </div>

      <PullToRefresh
        scrollRef={listRef}
        onRefresh={() => refreshScreen(queryClient, [["threads", organizationId]])}
        className="flex-1 overflow-y-auto bg-gray-50"
      >
        {isLoading ? (
          <LoadingSpinner text="Loading..." fullScreen />
        ) : isError ? (
          <p className="p-8 text-center text-gray-600">
            Threads could not be loaded.
          </p>
        ) : threads.length > 0 ? (
          <>
            <ul aria-label="Threads">
              {threads.map((thread) => (
                <li
                  key={thread.id}
                  data-thread-row={thread.id}
                  className="border-b border-gray-200"
                >
                  <Link
                    to={messagePath(
                      organizationId as number,
                      thread.channel.id,
                      thread.first_new_reply_id ?? thread.last_reply.id,
                      thread.id
                    )}
                    className="block px-4 py-3 hover:bg-gray-100 transition-colors"
                  >
                    <div className="flex items-center gap-1.5 mb-1 text-xs text-gray-500">
                      <ChannelIcon channel={thread.channel} />
                      <span className="min-w-0 truncate font-medium">
                        {channelLabel(thread.channel)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="shrink-0">
                        {thread.reply_count}{" "}
                        {thread.reply_count === 1 ? "reply" : "replies"}
                      </span>
                      {thread.new_reply_count > 0 && (
                        <span className="ml-auto shrink-0 bg-parletto-plum text-off-white rounded-full px-2 py-0.5 font-semibold">
                          {newRepliesLabel(thread.new_reply_count)}
                        </span>
                      )}
                    </div>
                    <div className="text-sm text-gray-900 line-clamp-2 break-words">
                      <strong className="font-semibold">
                        {thread.root.user.name}:
                      </strong>{" "}
                      {thread.root.excerpt || "(attachment)"}
                    </div>
                    {thread.new_reply_count > 0 && (
                      <div
                        data-thread-new-divider
                        className="mt-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-parletto-plum"
                      >
                        <span className="h-px flex-1 bg-parletto-plum/40" />
                        New
                        <span className="h-px flex-1 bg-parletto-plum/40" />
                      </div>
                    )}
                    <div
                      className={`mt-1 pl-3 border-l-2 ${
                        thread.new_reply_count > 0
                          ? "border-parletto-plum"
                          : "border-gray-200"
                      }`}
                    >
                      <div className="flex items-center gap-2 flex-wrap">
                        <strong className="text-gray-900 text-sm font-semibold">
                          {thread.last_reply.user.name}
                        </strong>
                        <span className="text-gray-500 text-xs">
                          {formatRelativeTime(thread.last_reply.created_at)}
                        </span>
                      </div>
                      <div className="text-gray-700 text-sm line-clamp-2 break-words">
                        {thread.last_reply.excerpt || "(attachment)"}
                      </div>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
            {hasNextPage && (
              <div className="p-4 text-center">
                <button
                  type="button"
                  onClick={() => fetchNextPage()}
                  disabled={isFetchingNextPage}
                  className="min-h-11 md:min-h-0 rounded px-3 py-1.5 text-sm font-medium text-parletto-plum hover:bg-gray-100 cursor-pointer disabled:opacity-50"
                >
                  {isFetchingNextPage ? "Loading..." : "Load more threads"}
                </button>
              </div>
            )}
          </>
        ) : (
          <div className="flex-1 flex items-center justify-center p-8">
            <div className="text-center max-w-lg">
              <MessagesSquare className="w-12 h-12 mx-auto mb-4 text-gray-300" />
              <p className="text-gray-600">{THREADS_EMPTY}</p>
            </div>
          </div>
        )}
      </PullToRefresh>
    </div>
  );
};
