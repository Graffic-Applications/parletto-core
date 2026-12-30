import React, { useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  InfiniteData,
  useInfiniteQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  AtSign,
  Bell,
  BellOff,
  CheckCheck,
  Hash,
  Lock,
  MessageSquareOff,
  MessagesSquare,
  MoreHorizontal,
} from "lucide-react";
import { toast } from "sonner";
import { useOrganization } from "../../contexts/OrganizationContext";
import { useAuth } from "../../contexts/AuthContext";
import {
  threadsService,
  ThreadSummary,
  ThreadsPage as ThreadsListPage,
} from "../../lib/services/threads";
import { messagesService } from "../../lib/services/messages";
import { useThreadActivity } from "../../lib/hooks/useThreadsUnread";
import { useRestoredScroll } from "../../lib/hooks/useRestoredScroll";
import { useLongPress } from "../../lib/hooks/useLongPress";
import { useMediaQuery } from "../../lib/hooks/useMediaQuery";
import { useThreadMute } from "../../lib/hooks/useThreadMute";
import { setThreadFollowing } from "../../lib/hooks/useThreadFollow";
import { CANCEL_PULL_EVENT } from "../../lib/hooks/usePullToRefresh";
import { messagePath } from "../../lib/utils/messageLinks";
import { formatRelativeTime } from "../../lib/utils/dateFormatting";
import { LoadingSpinner } from "../ui";
import { PullToRefresh, PULL_TO_REFRESH_QUERY } from "../ui/PullToRefresh";
import {
  SidebarMenuButton,
  SidebarRowMenuItem,
} from "../layout/SidebarRowMenu";
import { ThreadActionsSheet } from "../messages/ThreadActionsSheet";
import { refreshScreen } from "../layout/ForegroundRefresher";
import { ThreadReplyForm } from "../messages/ThreadPanel/ThreadReplyForm";
import { holdKeyboardForThreadReply } from "../../lib/utils/threadReplyFocus";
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

const noReplies = () => {};

/**
 * A row's "Reply…": the thread's own reply composer (same draft, Enter to
 * send), posting without leaving the list, as in Slack's Threads view. Only
 * the row being replied to mounts an editor; the others show a field that
 * opens it. On a phone the tap raises the keyboard right away, for the
 * composer to take it over when it mounts (PCORE-749).
 */
const ThreadRowReply: React.FC<{
  thread: ThreadSummary;
  organizationId: number;
  userId?: number;
  open: boolean;
  onOpen: () => void;
  onSent: () => void;
}> = ({ thread, organizationId, userId, open, onOpen, onSent }) => {
  const formRef = useRef<HTMLFormElement>(null);
  const repliesRef = useRef<HTMLDivElement>(null);

  if (!open) {
    return (
      <div className="px-4 pb-3">
        <button
          type="button"
          data-thread-row-reply
          aria-label={`Reply to ${thread.root.user.name}'s thread in ${channelLabel(thread.channel)}`}
          onClick={() => {
            holdKeyboardForThreadReply(thread.id);
            onOpen();
          }}
          className="w-full min-h-11 md:min-h-9 rounded-md border border-gray-300 bg-white px-3 text-left text-sm text-gray-500 hover:border-gray-400 cursor-text"
        >
          Reply…
        </button>
      </div>
    );
  }

  return (
    <div className="px-4 pb-3" data-thread-row-composer>
      <div className="rounded-md border border-gray-300 bg-white [&>div]:border-t-0">
        <ThreadReplyForm
          channelId={thread.channel.id}
          rootMessageId={thread.id}
          organizationId={organizationId}
          userId={userId}
          formRef={formRef}
          repliesContainerRef={repliesRef}
          onReplyAdded={onSent}
          setReplies={noReplies}
          queueSends={false}
        />
      </div>
    </div>
  );
};

/**
 * A thread on the list, with its actions as in Slack's Threads view
 * (PCORE-871): Unfollow thread, Mark as read with new replies, and the
 * thread's notifications, from a "…" button (shown on hover or focus on a
 * wider screen) as a menu, or on a phone from the button or a long press on
 * the row as a sheet. Threads have no "Mark unread": the server marks
 * unread only from a channel message.
 */
const ThreadRow: React.FC<{
  thread: ThreadSummary;
  organizationId: number;
  userId?: number;
  replying: boolean;
  onReply: () => void;
  onReplySent: () => void;
  onUnfollow: () => void;
  onMarkRead: () => void;
}> = ({
  thread,
  organizationId,
  userId,
  replying,
  onReply,
  onReplySent,
  onUnfollow,
  onMarkRead,
}) => {
  const linkRef = useRef<HTMLAnchorElement>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  // The list's phone layout, the one that pulls to refresh, as the sidebar's
  const phone = useMediaQuery(PULL_TO_REFRESH_QUERY);
  const { isMuted, toggleThreadMute } = useThreadMute(
    { id: thread.id, channel_id: thread.channel.id },
    thread.muted
  );

  const items: SidebarRowMenuItem[] = [
    ...(thread.new_reply_count > 0
      ? [{ label: "Mark as read", icon: CheckCheck, onSelect: onMarkRead }]
      : []),
    {
      // As the message menu says it
      label:
        isMuted === undefined
          ? "Thread notifications"
          : isMuted
            ? "Turn on thread notifications"
            : "Turn off thread notifications",
      icon: isMuted === true ? BellOff : Bell,
      onSelect: () => void toggleThreadMute(),
    },
    { label: "Unfollow thread", icon: MessageSquareOff, onSelect: onUnfollow },
  ];
  const label = `Thread in ${channelLabel(thread.channel)}`;

  const longPress = useLongPress({
    onLongPress: () => {
      // The rest of this touch is no pull to refresh
      linkRef.current?.dispatchEvent(new Event(CANCEL_PULL_EVENT, { bubbles: true }));
      setSheetOpen(true);
    },
  });
  const longPressHandlers = phone
    ? {
        onTouchStart: longPress.onTouchStart,
        onTouchEnd: longPress.onTouchEnd,
        onTouchCancel: longPress.onTouchCancel,
        onTouchMove: longPress.onTouchMove,
        onContextMenu: longPress.onContextMenu,
      }
    : {};

  const moreClass =
    "inline-flex items-center justify-center min-h-11 min-w-11 md:min-h-8 md:min-w-8 rounded text-gray-400 hover:text-parletto-plum hover:bg-gray-200 cursor-pointer";

  return (
    <li data-thread-row={thread.id} className="group relative border-b border-gray-200">
      <Link
        ref={linkRef}
        to={messagePath(
          organizationId,
          thread.channel.id,
          thread.first_new_reply_id ?? thread.last_reply.id,
          thread.id
        )}
        className="block pl-4 pr-12 md:pr-10 py-3 hover:bg-gray-100 transition-colors pointer-coarse:select-none pointer-coarse:[-webkit-touch-callout:none]"
        {...longPressHandlers}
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
          <strong className="font-semibold">{thread.root.user.name}:</strong>{" "}
          {thread.root.excerpt || "(attachment)"}
        </div>
        {thread.new_reply_count > 0 && (
          <div
            data-thread-new-divider
            className="mt-2 flex items-center gap-2 text-[0.6875rem] font-semibold uppercase tracking-wide text-parletto-plum"
          >
            <span className="h-px flex-1 bg-parletto-plum/40" />
            New
            <span className="h-px flex-1 bg-parletto-plum/40" />
          </div>
        )}
        <div
          className={`mt-1 pl-3 border-l-2 ${
            thread.new_reply_count > 0 ? "border-parletto-plum" : "border-gray-200"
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
      {/* Beside the link, which a button can't sit in; on a wider screen
          only on hover, or when focused, as Slack's */}
      <div
        data-thread-row-more
        className="absolute top-1 right-1 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 md:has-[[aria-expanded=true]]:opacity-100"
      >
        {phone ? (
          <button
            type="button"
            aria-label={`${label} options`}
            title={`${label} options`}
            aria-haspopup="dialog"
            className={moreClass}
            onClick={() => setSheetOpen(true)}
          >
            <MoreHorizontal className="w-5 h-5" />
          </button>
        ) : (
          <SidebarMenuButton label={`${label} options`} items={items} className={moreClass}>
            <MoreHorizontal className="w-4 h-4" />
          </SidebarMenuButton>
        )}
      </div>
      {thread.replies_open && (
        <ThreadRowReply
          thread={thread}
          organizationId={organizationId}
          userId={userId}
          open={replying}
          onOpen={onReply}
          onSent={onReplySent}
        />
      )}
      {phone && (
        <ThreadActionsSheet
          open={sheetOpen}
          title={label}
          items={items}
          onClose={() => setSheetOpen(false)}
        />
      )}
    </li>
  );
};

/**
 * Threads: every thread the user started or replied to, in
 * channels and DMs they are still in, those with new replies first (marked
 * "New"), then newest reply first. A row opens the thread on its first new
 * reply, or its newest; the thread panel marks it read, which clears
 * "N new replies" here and on the parent in the channel. The list is fetched
 * again on every thread reply or read from the cable. Back from a thread
 * lands on the same rows. "Reply…" under a row replies to the thread in
 * place; the row then shows the reply and moves up, so it is scrolled into
 * view. A row's "…" (a long press on a phone) unfollows the thread, marks it
 * read or turns its notifications off or on (ThreadRow).
 */
export const ThreadsPage: React.FC = () => {
  const { currentOrganization } = useOrganization();
  const organizationId = currentOrganization?.id;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  // The row whose "Reply…" is open, one at a time
  const [replyingTo, setReplyingTo] = useState<number | null>(null);
  // Threads unfollowed here: off the list at once, and kept off by a
  // fetch the cable starts before the server has them unfollowed
  const [unfollowed, setUnfollowed] = useState<ReadonlySet<number>>(new Set());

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
  const shownThreads = threads.filter(({ id }) => !unfollowed.has(id));
  const base = `/organizations/${organizationId}`;
  const listRef = useRef<HTMLDivElement>(null);
  useRestoredScroll(listRef, threads.length > 0);

  const setUnfollowedId = (id: number, hidden: boolean) =>
    setUnfollowed((ids) => {
      const next = new Set(ids);
      if (hidden) next.add(id);
      else next.delete(id);
      return next;
    });

  // The sidebar's bold Threads item counts threads with new replies
  const unreadKey = ["threadsUnread", organizationId];
  const countOneReadThread = () =>
    queryClient.setQueryData<{ unread_threads: number; unread_mentions: number }>(
      unreadKey,
      (counts) =>
        counts && {
          ...counts,
          unread_threads: Math.max(0, counts.unread_threads - 1),
        }
    );

  // Off the list at once, with an Undo that follows it again
  const unfollow = async (thread: ThreadSummary) => {
    setUnfollowedId(thread.id, true);
    if (thread.new_reply_count > 0) countOneReadThread();
    const root = { id: thread.id, channel_id: thread.channel.id };
    const response = await setThreadFollowing(
      { ...root, following: true },
      false,
      queryClient
    );
    if (!response) {
      setUnfollowedId(thread.id, false);
      queryClient.invalidateQueries({ queryKey: unreadKey });
      toast.error("Couldn't unfollow the thread");
      return;
    }
    toast("Unfollowed thread", {
      duration: 5000,
      action: {
        label: "Undo",
        onClick: async () => {
          const followed = await setThreadFollowing(
            { ...root, following: false },
            true,
            queryClient
          );
          if (followed) setUnfollowedId(thread.id, false);
          else toast.error("Couldn't follow the thread again");
        },
      },
    });
  };

  // As opening it would, without leaving the list
  const markRead = async (thread: ThreadSummary) => {
    queryClient.setQueryData<InfiniteData<ThreadsListPage>>(
      ["threads", organizationId],
      (cached) =>
        cached && {
          ...cached,
          pages: cached.pages.map((page) => ({
            ...page,
            threads: page.threads.map((t) =>
              t.id === thread.id
                ? { ...t, new_reply_count: 0, first_new_reply_id: null }
                : t
            ),
          })),
        }
    );
    countOneReadThread();
    await messagesService
      .markRead(thread.channel.id, thread.id)
      .catch(console.error);
    queryClient.invalidateQueries({ queryKey: unreadKey });
    await refetch();
  };

  // Replying reads the thread, as opening it does: no more "N new replies".
  // The sent reply shows in the row once the list is fetched again, and the
  // row moves up with it: keep it, and the composer, in view
  const onReplySent = async (thread: ThreadSummary) => {
    if (thread.new_reply_count > 0) {
      await messagesService
        .markRead(thread.channel.id, thread.id)
        .catch(console.error);
    }
    await refetch();
    requestAnimationFrame(() =>
      listRef.current
        ?.querySelector(`[data-thread-row="${thread.id}"]`)
        ?.scrollIntoView?.({ block: "nearest" })
    );
  };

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
              {shownThreads.map((thread) => (
                <ThreadRow
                  key={thread.id}
                  thread={thread}
                  organizationId={organizationId as number}
                  userId={user?.id}
                  replying={replyingTo === thread.id}
                  onReply={() => setReplyingTo(thread.id)}
                  onReplySent={() => void onReplySent(thread)}
                  onUnfollow={() => void unfollow(thread)}
                  onMarkRead={() => void markRead(thread)}
                />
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
