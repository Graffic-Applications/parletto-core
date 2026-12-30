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
import { INBOX_QUERY_KEY, useInbox } from "../../lib/hooks/useInbox";
import { ActivityFilter, ACTIVITY_FILTERS, useActivityFilter } from "../../lib/hooks/useActivityFilter";
import { messagePath } from "../../lib/utils/messageLinks";
import { formatRelativeTime } from "../../lib/utils/dateFormatting";
import { highlightKeywords } from "../../lib/utils/keywordHighlight";
import {
  hasGroupMention,
  markOwnMentions,
  useOwnMentionGroups,
} from "../../lib/utils/ownMentions";
import { LoadingSpinner } from "../ui";
import BackButton from "../ui/BackButton";
import ChannelName from "../ui/ChannelName";
import { ReactionEmoji } from "../ui/ReactionEmoji";
import { PullToRefresh } from "../ui/PullToRefresh";
import { refreshScreen } from "../layout/ForegroundRefresher";
import { InboxInvitations } from "./InboxInvitations";

export const ACTIVITY_EMPTY =
  "No activity yet. Mentions of you, replies in your threads and reactions to your messages show up here.";

// Each chip's label and what its list says when there is nothing in it
const FILTER_LABELS: Record<ActivityFilter, { label: string; empty: string }> = {
  all: { label: "All", empty: ACTIVITY_EMPTY },
  mentions: {
    label: "Mentions",
    empty: "No mentions yet. When someone mentions you, it shows up here.",
  },
  threads: {
    label: "Threads",
    empty: "No thread replies yet. Replies in threads you follow show up here.",
  },
  reactions: {
    label: "Reactions",
    empty: "No reactions yet. Reactions to your messages show up here.",
  },
  invitations: {
    label: "Invitations",
    empty: "No invitations. Invitations to join other organizations show up here.",
  },
};

/**
 * The row of filter chips under Activity's title, as Slack's Activity tab:
 * tabs, so the arrow keys, Home and End move between them. It scrolls
 * sideways when it doesn't fit a narrow phone.
 */
const ActivityFilterChips: React.FC<{
  filter: ActivityFilter;
  onChange: (filter: ActivityFilter) => void;
}> = ({ filter, onChange }) => {
  const chipRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKeyDown = (event: React.KeyboardEvent, index: number) => {
    const last = ACTIVITY_FILTERS.length - 1;
    const next =
      event.key === "ArrowRight"
        ? index === last ? 0 : index + 1
        : event.key === "ArrowLeft"
          ? index === 0 ? last : index - 1
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? last
              : null;
    if (next === null) return;
    event.preventDefault();
    onChange(ACTIVITY_FILTERS[next]);
    chipRefs.current[next]?.focus();
  };
  return (
    <div
      role="tablist"
      aria-label="Filter activity"
      className="flex items-center gap-2 px-4 py-2 md:px-6 overflow-x-auto [scrollbar-width:none] border-b border-gray-200 bg-white shrink-0"
      data-activity-filters
    >
      {ACTIVITY_FILTERS.map((name, index) => {
        const selected = filter === name;
        return (
          <button
            key={name}
            ref={(element) => {
              chipRefs.current[index] = element;
            }}
            type="button"
            role="tab"
            id={`activity-filter-${name}`}
            aria-selected={selected}
            aria-controls="activity-filter-panel"
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(name)}
            onKeyDown={(event) => onKeyDown(event, index)}
            data-activity-filter={name}
            className={`shrink-0 whitespace-nowrap rounded-full border px-4 min-h-11 md:min-h-8 text-sm font-medium cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-parletto-plum focus-visible:ring-offset-1 ${
              selected
                ? "bg-parletto-plum border-parletto-plum text-off-white"
                : "bg-white border-gray-300 text-gray-700 hover:bg-gray-100"
            }`}
          >
            {FILTER_LABELS[name].label}
          </button>
        );
      })}
    </div>
  );
};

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
  // Mentions of the viewer get the highlighted chip, as in the channel
  const { user } = useAuth();
  const ownGroups = useOwnMentionGroups(
    user?.id,
    !reaction && hasGroupMention(message.content)
  );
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
            __html: reaction
              ? message.content
              : highlightKeywords(
                  markOwnMentions(message.content, { name: user?.name, groups: ownGroups }),
                  keywords
                ),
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
 * thread reply or read from the cable. The chips narrow it to one kind,
 * Mentions and Reactions paged by the server by type so "Load older" stays
 * right (PCORE-881).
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
  const { filter, setFilter } = useActivityFilter(user?.id, organizationId);
  const { notifications: invitations, isLoading: invitationsLoading } = useInbox();
  const showsActivity = filter === "all" || filter === "mentions" || filter === "reactions";
  const showsThreads = filter === "all" || filter === "threads";
  const showsInvitations = filter === "all" || filter === "invitations";

  // Every type's pages, for a refresh
  const activityKey = ["activity", organizationId];
  const activityType = filter === "mentions" || filter === "reactions" ? filter : "all";
  const activity = useInfiniteQuery({
    queryKey: [...activityKey, activityType],
    queryFn: ({ pageParam }) => activityService.list(activityType, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) =>
      lastPage.has_more && lastPage.next_before ? lastPage.next_before : undefined,
    enabled: !!organizationId && showsActivity,
  });
  // Shared with the Threads page
  const threadsKey = ["threads", organizationId];
  const threads = useInfiniteQuery({
    queryKey: threadsKey,
    queryFn: ({ pageParam }) => threadsService.list(pageParam),
    initialPageParam: 1,
    getNextPageParam: (lastPage) => (lastPage.has_more ? lastPage.page + 1 : undefined),
    enabled: !!organizationId && showsThreads,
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
      items: showsActivity ? (activity.data?.pages ?? []).flatMap((page) => page.items) : [],
      hasMore: showsActivity && !!activity.hasNextPage,
    },
    {
      items: showsThreads
        ? (threads.data?.pages ?? [])
            .flatMap((page) => page.threads)
            .filter(({ id }) => !seenThreads.has(id) && !!seenThreads.add(id))
        : [],
      hasMore: showsThreads && !!threads.hasNextPage,
    },
    user?.id
  );
  const seenItems = new Set<string>();
  const items = feed.filter(({ key }) => !seenItems.has(key) && !!seenItems.add(key));

  const isLoading = (showsActivity && activity.isLoading) || (showsThreads && threads.isLoading);
  // An error only when every feed the chip shows failed
  const isError = (!showsActivity || activity.isError) && (!showsThreads || threads.isError);
  const activityMore = showsActivity && !!activity.hasNextPage;
  const threadsMore = showsThreads && !!threads.hasNextPage;
  const hasMore = activityMore || threadsMore;
  const loadingOlder = activity.isFetchingNextPage || threads.isFetchingNextPage;
  const loadOlder = () => {
    if (activityMore) activity.fetchNextPage();
    if (threadsMore) threads.fetchNextPage();
  };
  const emptyState = (
    <div className="flex-1 flex items-center justify-center p-8">
      <div className="text-center max-w-lg">
        <Bell className="w-12 h-12 mx-auto mb-4 text-gray-300" />
        <p className="text-gray-600">{FILTER_LABELS[filter].empty}</p>
      </div>
    </div>
  );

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

      <ActivityFilterChips filter={filter} onChange={setFilter} />

      <PullToRefresh
        scrollRef={listRef}
        onRefresh={() => refreshScreen(queryClient, [activityKey, threadsKey, INBOX_QUERY_KEY])}
        className="flex-1 overflow-y-auto bg-gray-50"
      >
        <div role="tabpanel" id="activity-filter-panel" aria-labelledby={`activity-filter-${filter}`}>
          {showsInvitations && (
            <section aria-label="Invitations" className="empty:hidden p-4 border-b border-gray-200">
              <InboxInvitations />
            </section>
          )}
          {filter === "invitations" ? (
            invitationsLoading ? (
              <LoadingSpinner text="Loading..." fullScreen />
            ) : (
              invitations.length === 0 && emptyState
            )
          ) : isLoading ? (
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
            emptyState
          )}
        </div>
      </PullToRefresh>
    </div>
  );
};
