import React, { useRef } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { Bell } from "lucide-react";
import { useOrganization } from "../../contexts/OrganizationContext";
import { useAuth } from "../../contexts/AuthContext";
import { useNotificationSubscription } from "../../contexts/NotificationsContext";
import { activityService, ActivityItem } from "../../lib/services/activity";
import { threadsService, ThreadSummary } from "../../lib/services/threads";
import { useThreadActivity } from "../../lib/hooks/useThreadsUnread";
import { INBOX_QUERY_KEY } from "../../lib/hooks/useInbox";
import { messagePath } from "../../lib/utils/messageLinks";
import { formatRelativeTime } from "../../lib/utils/dateFormatting";
import { highlightKeywords } from "../../lib/utils/keywordHighlight";
import { LoadingSpinner } from "../ui";
import BackButton from "../ui/BackButton";
import ChannelName from "../ui/ChannelName";
import { ReactionEmoji } from "../ui/ReactionEmoji";
import { PullToRefresh } from "../ui/PullToRefresh";
import { refreshScreen } from "../layout/ForegroundRefresher";
import { InboxInvitations } from "./InboxInvitations";

export const ACTIVITY_EMPTY =
  "No activity yet. Mentions of you, replies in your threads and reactions to your messages show up here.";

type FeedItem =
  | { kind: "activity"; key: string; time: number; item: ActivityItem }
  | { kind: "thread"; key: string; time: number; thread: ThreadSummary };

const channelLabel = (channel: { name: string; kind?: string }) =>
  channel.kind === "direct_message"
    ? `@${channel.name}`
    : channel.kind === "private_channel"
      ? `🔒${channel.name}`
      : `#${channel.name}`;

const newRepliesLabel = (count: number) =>
  `${count} new ${count === 1 ? "reply" : "replies"}`;

/**
 * Merges the two feeds, newest first. A feed with older pages left only
 * shows down to its oldest loaded item, so an item from its next page can't
 * belong above one already shown from the other. A thread whose newest
 * reply is the user's own is left out: nothing to see there.
 */
export const mergeFeed = (
  activity: { items: ActivityItem[]; hasMore: boolean },
  threads: { items: ThreadSummary[]; hasMore: boolean },
  userId?: number
): FeedItem[] => {
  const feed: FeedItem[] = [
    ...activity.items.map((item) => ({
      kind: "activity" as const,
      key: `${item.kind}-${item.id}`,
      time: Date.parse(item.created_at),
      item,
    })),
    ...threads.items.map((thread) => ({
      kind: "thread" as const,
      key: `thread-${thread.id}`,
      time: Date.parse(thread.last_reply.created_at),
      thread,
    })),
  ];
  const oldest = (times: number[]) => (times.length ? Math.min(...times) : Infinity);
  const cutoff = Math.max(
    activity.hasMore ? oldest(feed.filter((f) => f.kind === "activity").map((f) => f.time)) : -Infinity,
    threads.hasMore ? oldest(feed.filter((f) => f.kind === "thread").map((f) => f.time)) : -Infinity
  );
  return feed
    .filter((f) => f.time >= cutoff)
    .filter((f) => f.kind !== "thread" || f.thread.last_reply.user.id !== userId)
    .sort((a, b) => b.time - a.time);
};

const ActivityRow: React.FC<{
  item: ActivityItem;
  organizationId: number;
  keywords?: string[];
}> = ({ item, organizationId, keywords }) => {
  const { message } = item;
  const reaction = item.kind === "reaction";
  return (
    <Link
      to={messagePath(organizationId, message.channel.id, message.id, message.thread_root_id)}
      data-activity-kind={item.kind}
      className="flex gap-3 p-4 hover:bg-gray-100 transition-colors border-b border-gray-200"
    >
      <div className="flex-shrink-0">
        {reaction ? (
          <div className="w-10 h-10 rounded-full bg-white border border-gray-200 flex items-center justify-center text-2xl">
            <ReactionEmoji emoji={item.emoji as string} />
          </div>
        ) : (
          <div className="w-10 h-10 rounded-full bg-parletto-plum flex items-center justify-center text-off-white font-semibold text-sm">
            {item.user.name.charAt(0).toUpperCase()}
          </div>
        )}
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex flex-wrap items-center gap-x-2 mb-1">
          <strong className="text-gray-900 text-sm font-semibold">{item.user.name}</strong>
          <span className="text-gray-500 text-xs">
            {reaction ? "reacted to your message in" : "mentioned you in"}
          </span>
          <span className="text-parletto-plum text-sm font-medium">
            {channelLabel(message.channel)}
          </span>
          <span className="text-gray-500 text-xs">
            {formatRelativeTime(item.created_at)}
          </span>
        </div>
        <div
          className={`text-sm line-clamp-2 break-words ${reaction ? "text-gray-600" : "text-gray-800"}`}
          dangerouslySetInnerHTML={{
            __html: reaction ? message.content : highlightKeywords(message.content, keywords),
          }}
        />
      </div>
    </Link>
  );
};

const ThreadRow: React.FC<{ thread: ThreadSummary; organizationId: number }> = ({
  thread,
  organizationId,
}) => {
  const unread = thread.new_reply_count > 0;
  return (
    <Link
      to={messagePath(
        organizationId,
        thread.channel.id,
        thread.first_new_reply_id ?? thread.last_reply.id,
        thread.id
      )}
      data-activity-kind="thread"
      data-activity-unread={unread || undefined}
      className="flex gap-3 p-4 hover:bg-gray-100 transition-colors border-b border-gray-200"
    >
      <div className="flex-shrink-0">
        <div className="w-10 h-10 rounded-full bg-parletto-plum flex items-center justify-center text-off-white font-semibold text-sm">
          {thread.last_reply.user.name.charAt(0).toUpperCase()}
        </div>
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex flex-wrap items-center gap-x-2 mb-1">
          <strong className="text-gray-900 text-sm font-semibold">
            {thread.last_reply.user.name}
          </strong>
          <span className="text-gray-500 text-xs">replied in a thread in</span>
          <span className="text-parletto-plum text-sm font-medium">
            {channelLabel(thread.channel)}
          </span>
          <span className="text-gray-500 text-xs">
            {formatRelativeTime(thread.last_reply.created_at)}
          </span>
        </div>
        <div className={`text-sm line-clamp-2 break-words ${unread ? "text-gray-900 font-semibold" : "text-gray-800"}`}>
          {thread.last_reply.excerpt || "(attachment)"}
        </div>
        <div className="mt-1 flex items-center gap-2 text-xs text-gray-500 min-w-0">
          <span className="truncate">
            {thread.root.user.name}: {thread.root.excerpt || "(attachment)"}
          </span>
          {unread && (
            <span className="ml-auto shrink-0 bg-parletto-plum text-off-white rounded-full px-2 py-0.5 font-semibold">
              {newRepliesLabel(thread.new_reply_count)}
            </span>
          )}
        </div>
      </div>
    </Link>
  );
};

/**
 * Activity, the phone bell's page, as Slack's: pending invitations to other
 * organizations on top when there are any, then mentions of the user,
 * replies in their threads (a thread once, at its newest reply) and
 * reactions to their messages, newest first. A row opens the message, or
 * the thread on its first new reply. The same data as Your Mentions
 * (/api/v1/activity) and Threads (/api/v1/threads), fetched again on every
 * thread reply or read from the cable.
 */
export const ActivityPage: React.FC = () => {
  const { currentOrganization } = useOrganization();
  const organizationId = currentOrganization?.id;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  // Notification keywords are marked, as in the channel
  const keywords = user?.notification_keywords;
  const listRef = useRef<HTMLDivElement>(null);

  const activityKey = ["activity", organizationId];
  const activity = useInfiniteQuery({
    queryKey: activityKey,
    queryFn: ({ pageParam }) => activityService.list("all", pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) =>
      lastPage.has_more && lastPage.next_before ? lastPage.next_before : undefined,
    enabled: !!organizationId,
  });
  // Shared with the Threads page
  const threadsKey = ["threads", organizationId];
  const threads = useInfiniteQuery({
    queryKey: threadsKey,
    queryFn: ({ pageParam }) => threadsService.list(pageParam),
    initialPageParam: 1,
    getNextPageParam: (lastPage) => (lastPage.has_more ? lastPage.page + 1 : undefined),
    enabled: !!organizationId,
  });

  useThreadActivity(() => {
    threads.refetch();
  });
  useNotificationSubscription((data) => {
    if (data.type === "mention") activity.refetch();
  });

  // A thread can move up to an earlier page between fetches
  const seenThreads = new Set<number>();
  const feed = mergeFeed(
    {
      items: (activity.data?.pages ?? []).flatMap((page) => page.items),
      hasMore: !!activity.hasNextPage,
    },
    {
      items: (threads.data?.pages ?? [])
        .flatMap((page) => page.threads)
        .filter(({ id }) => !seenThreads.has(id) && !!seenThreads.add(id)),
      hasMore: !!threads.hasNextPage,
    },
    user?.id
  );
  const seenItems = new Set<string>();
  const items = feed.filter(({ key }) => !seenItems.has(key) && !!seenItems.add(key));

  const isLoading = activity.isLoading || threads.isLoading;
  const isError = activity.isError && threads.isError;
  const hasMore = !!activity.hasNextPage || !!threads.hasNextPage;
  const loadingOlder = activity.isFetchingNextPage || threads.isFetchingNextPage;
  const loadOlder = () => {
    if (activity.hasNextPage) activity.fetchNextPage();
    if (threads.hasNextPage) threads.fetchNextPage();
  };

  return (
    <div className="flex-1 flex flex-col overflow-hidden" data-activity-page>
      <div className="px-4 py-1.5 md:p-6 border-b border-gray-200 bg-white" data-page-header>
        <div className="flex flex-row items-center gap-2">
          <BackButton
            onBack={() => navigate(organizationId ? `/organizations/${organizationId}` : "/")}
          />
          <ChannelName icon={<Bell className="w-4 h-4" />} text="Activity" />
        </div>
      </div>

      <PullToRefresh
        scrollRef={listRef}
        onRefresh={() => refreshScreen(queryClient, [activityKey, threadsKey, INBOX_QUERY_KEY])}
        className="flex-1 overflow-y-auto bg-gray-50"
      >
        <section aria-label="Invitations" className="empty:hidden p-4 border-b border-gray-200">
          <InboxInvitations />
        </section>
        {isLoading ? (
          <LoadingSpinner text="Loading..." fullScreen />
        ) : isError ? (
          <p className="p-8 text-center text-gray-600">Activity could not be loaded.</p>
        ) : items.length > 0 ? (
          <>
            <div aria-label="Activity" role="list">
              {items.map((entry) => (
                <div role="listitem" key={entry.key}>
                  {entry.kind === "thread" ? (
                    <ThreadRow thread={entry.thread} organizationId={organizationId as number} />
                  ) : (
                    <ActivityRow
                      item={entry.item}
                      organizationId={organizationId as number}
                      keywords={keywords}
                    />
                  )}
                </div>
              ))}
            </div>
            {hasMore && (
              <div className="p-4 text-center">
                <button
                  type="button"
                  onClick={loadOlder}
                  disabled={loadingOlder}
                  className="min-h-11 md:min-h-0 rounded px-3 py-1.5 text-sm font-medium text-parletto-plum hover:bg-gray-100 cursor-pointer disabled:opacity-50"
                >
                  {loadingOlder ? "Loading..." : "Load older"}
                </button>
              </div>
            )}
          </>
        ) : (
          <div className="flex-1 flex items-center justify-center p-8">
            <div className="text-center max-w-lg">
              <Bell className="w-12 h-12 mx-auto mb-4 text-gray-300" />
              <p className="text-gray-600">{ACTIVITY_EMPTY}</p>
            </div>
          </div>
        )}
      </PullToRefresh>
    </div>
  );
};
