import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  forwardRef,
  useImperativeHandle,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { useInView } from "react-intersection-observer";
import { Message } from "./Message";
import { ThreadPanel } from "./ThreadPanel/ThreadPanel";
import { formatISO, isSameDay } from "date-fns";
import { UnreadDividerLine } from "./UnreadDividerLine";
import { DateDivider } from "./DateDivider";
import { NewItemsPill } from "./NewItemsPill";
import { messagesService } from "../../lib/services/messages";
import {
  cacheConversationMessages,
  cacheThread,
  readCachedConversation,
  readCachedThread,
} from "../../lib/utils/organizationCache";
import { Message as MessageType } from "../../types";
import {
  useNotifications,
  useNotificationSubscription,
  NotificationData,
} from "../../contexts/NotificationsContext";
import {
  useOrganizationRole,
  useMessages,
  useNotificationHandlers,
} from "../../lib/hooks";
import { MessageEditDialog } from "../dialogs/MessageEditDialog";
import {
  composerKey,
  editsInComposer,
  startComposerEdit,
} from "../../lib/hooks/useComposerEdit";
import { ImageDialog, type ViewerImage } from "../dialogs/ImageDialog";
import { useOrganization } from "../../contexts/OrganizationContext";
import { useAuth } from "../../contexts/AuthContext";
import { useThreadPanel } from "../../contexts/ThreadPanelContext";
import { LoadingSpinner } from "../ui";
import { handleApiError } from "../../lib/utils/errorHandling";
import { reportChannelNotFound } from "../../lib/utils/channelAccess";
import { useScrollToBottom } from "../../lib/utils/scrollUtils";
import { useKeepAtBottom } from "../../lib/hooks/useKeepAtBottom";
import { isNearBottom } from "../../lib/hooks/useNewItemsPill";
import { useJumpToPresentPill } from "../../lib/hooks/useJumpToPresentPill";
import { useStuckDateDivider } from "../../lib/hooks/useStuckDateDivider";
import {
  applyChannelView,
  type ChannelView,
  useChannelViewMemory,
  viewToRestore,
} from "../../lib/hooks/useChannelViewMemory";
import {
  unreadDividerOffset,
  unreadJumpPillLabel,
  useMessageListPills,
} from "../../lib/hooks/useUnreadJumpPill";
import { useLogLive } from "../../lib/hooks/useLogLive";
import { highlightMessage } from "../../lib/utils/messageLinks";
import { toDateInputValue } from "../../lib/utils/jumpToDate";
import {
  findFirstUnread,
  UNREAD_LOAD_CAP,
} from "../../lib/utils/unreadDivider";
import { findLastEditableMessage } from "../../lib/utils/editLastMessage";
import { openReactionPickerOnLatest } from "../../lib/utils/reactToLatestMessage";
import { useMessageRovingFocus } from "../../lib/hooks/useMessageRovingFocus";
import { groupMessages } from "../../lib/utils/messageGrouping";
import {
  onPendingMessageSent,
  pendingConversation,
  usePendingMessages,
} from "../../lib/pendingMessages";
import { PendingMessageRows } from "./PendingMessageRow";
import { UnresolvedMentionsNotice } from "./UnresolvedMentionsNotice";

// How close to the visible top the sentinel loads the previous page
const SENTINEL_MARGIN_PX = 80;

interface MessageListProps {
  channelId: number;
  currentUserId?: number;
  // Thread root from the URL; its panel is opened on mount and whenever it changes
  threadRootId?: number;
  // Message from a message link (?message=:id): the history around it is
  // loaded and it is scrolled to and highlighted
  linkedMessageId?: number;
  // Called when the list leaves a message link for the newest page, so the
  // page can drop ?message= from the URL
  onJumpToLatest?: () => void;
  onMessageClick?: (messageId: number) => void;
  // Accessible name of the message log, from messageListLabel
  ariaLabel: string;
  // Phones: the conversation under "Thread" in the thread header, from
  // threadChannelLabel
  threadChannelLabel?: string;
  // The thread composer's "Also send to #channel" checkbox, from alsoSendLabel
  alsoSendLabel?: string;
  // An archived channel's threads show this note instead of the reply form
  repliesClosedNote?: string;
  // Phones: the thread header's Search button
  onSearchFromThread?: () => void;
  // The channel's last_read_at from before it was opened: the "New messages"
  // divider goes before the first message from someone else after it
  lastReadAt?: string | null;
  // False while lastReadAt is still being fetched; the list stays in its
  // loading state until then, so it opens at its scroll position without a
  // jump (the channel page loads both at once, PCORE-732)
  readStateReady?: boolean;
  // The start of the channel (ChannelIntro): shown when it is empty and
  // above its oldest message once the whole history is loaded. Without it
  // an empty channel says "No messages yet".
  intro?: ReactNode;
}

export interface MessageListHandle {
  openThread: (messageId: number) => void;
  // Edits your newest loaded message you can edit (the edit dialog, or the
  // composer on a phone); false when there is none
  editLastOwnMessage: () => boolean;
  // Opens the reaction picker on the newest message, focus going back to
  // `returnFocusTo` when it closes; false when there is none
  reactToLatestMessage: (returnFocusTo: HTMLElement) => boolean;
  // Shift+Tab in the composer: focuses the newest message, Esc going back to
  // `returnFocusTo`; false when there is none
  focusLatestMessage: (returnFocusTo: HTMLElement) => boolean;
}

interface LinkTarget {
  id: number;
  // Set when the linked message is a reply
  threadRootId?: number;
}

interface UnreadDivider {
  messageId: number;
  // The first unread message is older than the loaded history
  above: boolean;
  // Newest message when the channel was opened: the list stays on the
  // divider until a newer one arrives
  newestId: number;
}

interface ThreadPanelState {
  rootMessage: MessageType;
  replies: MessageType[];
  hasMoreReplies: boolean;
  oldestReplyId: number | null;
  olderReplyCount: number;
  firstNewReplyId: number | null;
  syncedAt?: string;
  // The cable subscribed while the thread was being read
  catchUpOnOpen: boolean;
}

// The loaded page, plus the live messages broadcast while it was being
// read that it doesn't have yet: replacing the list would drop them
const withLiveMessages = (loaded: MessageType[], live: MessageType[]) => {
  const newestId = loaded.reduce((max, m) => Math.max(max, m.id), 0);
  const newer = live.filter((m) => m.id > newestId);
  return newer.length === 0 ? loaded : [...loaded, ...newer];
};

const validDate = (value: string | undefined) => {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date : null;
};

// A date divider goes above the first loaded message and each message on a
// later day than the one before it, in the user's time zone
const startsDay = (prev: MessageType | undefined, message: MessageType) => {
  const day = validDate(message.created_at);
  if (!day) return false;
  const prevDay = validDate(prev?.created_at);
  return !prevDay || !isSameDay(prevDay, day);
};

export const MessageList = forwardRef<MessageListHandle, MessageListProps>(
  (
    {
      channelId,
      currentUserId,
      threadRootId,
      linkedMessageId,
      onJumpToLatest,
      ariaLabel,
      threadChannelLabel,
      alsoSendLabel,
      repliesClosedNote,
      onSearchFromThread,
      lastReadAt,
      readStateReady = true,
      intro,
    },
    ref,
  ) => {
    const {
      messages,
      setMessages,
      editingMessage,
      setEditingMessage,
      deleteMessage,
      toggleReaction,
    } = useMessages({
      channelId,
      currentUserId,
      onDeleteMode: "mark-deleted",
    });
    const [hasMore, setHasMore] = useState(true);
    const [oldestId, setOldestId] = useState<number | undefined>();
    const [loading, setLoading] = useState(true);
    const [loadingOlder, setLoadingOlder] = useState(false);
    // The list opens at the top until it is scrolled to the bottom or the
    // linked message, so the sentinel waits for that to not load a page early
    const [positioned, setPositioned] = useState(false);
    // After opening a message link the loaded history can stop short of the
    // newest message. Live messages aren't appended then, as they would
    // leave a gap; "Jump to present" loads the newest page instead.
    const [hasNewer, setHasNewer] = useState(false);
    const hasNewerRef = useRef(false);
    hasNewerRef.current = hasNewer;
    const [linkTarget, setLinkTarget] = useState<LinkTarget | null>(null);
    // Switching back to a channel left away from the newest messages: the
    // view it is put back in (PCORE-923)
    const [restoredView, setRestoredView] = useState<ChannelView | null>(
      null,
    );
    // The channel the list was last positioned for: until the new one is,
    // the rows shown are still the previous channel's
    const [positionedChannelId, setPositionedChannelId] = useState<
      number | null
    >(null);
    // Placed once per load, so it stays put while the channel is open
    const [unreadDivider, setUnreadDivider] = useState<UnreadDivider | null>(
      null,
    );
    const [unreadPlaced, setUnreadPlaced] = useState(false);
    const loadedChannelRef = useRef<number | undefined>(undefined);
    const jumpToLatestRef = useRef<() => void>(() => {});
    const catchUpRef = useRef<() => void>(() => {});
    // Cable subscriptions confirmed while the list is mounted (the first
    // connect or a reconnect). A read sent before one of them may have missed
    // a broadcast: the history load notes the count when its request goes
    // out, and catches up after loading if it has moved since.
    const cableConnectsRef = useRef(0);
    const loadSentAtConnectsRef = useRef<number | null>(null);
    // The server's time before its read of the loaded messages: a change
    // missed while the cable was down is at or after it
    const syncedAtRef = useRef<string | undefined>(undefined);
    const [selectedImage, setSelectedImage] = useState<{
      images: ViewerImage[];
      index: number;
    } | null>(null);
    const [threadPanelState, setThreadPanelState] =
      useState<ThreadPanelState | null>(null);

    const containerRef = useRef<HTMLDivElement>(null);
    // Set while an older page is in flight, so the sentinel can't start a second one
    const loadingOlderRef = useRef(false);
    // Incremented on every reload so an older page from a previous load is dropped
    const loadRequestRef = useRef(0);
    // Scroll height and offset before older messages are prepended, used to
    // keep the same messages in view afterwards
    const prependScrollRef = useRef<{ height: number; top: number } | null>(
      null,
    );
    // Incremented on every thread open so a slow response can't replace a newer thread
    const threadRequestRef = useRef(0);
    const { ref: topSentinelRef, inView } = useInView({
      threshold: 0,
      rootMargin: `${SENTINEL_MARGIN_PX}px`,
    });
    const sentinelElementRef = useRef<HTMLDivElement | null>(null);
    const setSentinelRef = useCallback(
      (el: HTMLDivElement | null) => {
        sentinelElementRef.current = el;
        topSentinelRef(el);
      },
      [topSentinelRef],
    );
    const { currentOrganization } = useOrganization();
    const { data: userRole } = useOrganizationRole();
    const isOrganizationOwner = userRole === "owner";
    const { user: currentUser, issueAssetCookie } = useAuth();
    const { openThread, closeThread } = useThreadPanel();
    const { markAsRead, markUnread, unreadCounts } = useNotifications();
    const unreadCountsRef = useRef(unreadCounts);
    unreadCountsRef.current = unreadCounts;
    const { scrollDelayed } = useScrollToBottom(containerRef);
    // Loading until the messages and the read state are both in: the list
    // is only rendered after that, once there are messages to show
    const pending = loading || !readStateReady;
    const listMounted = !pending && messages.length > 0;
    useKeepAtBottom(containerRef, listMounted);

    // Whether the list was near the newest message before the latest ones
    // were added: kept up to date on scroll, as an added message makes the
    // list taller without scrolling it. Near the bottom the list follows new
    // messages; scrolled up to older ones you stay where you are and get the
    // "New messages" pill for someone else's (PCORE-646). Scrolled down past
    // the unread divider, "↑ N new messages" takes you back to it instead
    // (PCORE-884); only one of the two shows at a time.
    const followingRef = useRef(true);
    const { up: unreadJumpPill, down: newMessagesPill } = useMessageListPills(
      containerRef,
      isNearBottom,
      unreadDivider?.messageId ?? null,
      listMounted,
    );
    const { show: showNewMessagesPill, hide: hideNewMessagesPill } =
      newMessagesPill;
    useEffect(() => {
      const container = containerRef.current;
      if (!listMounted || !container) return;
      const onScroll = () => {
        followingRef.current = isNearBottom(container);
      };
      container.addEventListener("scroll", onScroll, { passive: true });
      return () => container.removeEventListener("scroll", onScroll);
    }, [listMounted]);
    // Your own message is scrolled to wherever you are
    const followNewest = useCallback(
      (newest: MessageType | undefined) => {
        if (followingRef.current || newest?.user_id === currentUserId) {
          scrollDelayed(100);
        } else {
          showNewMessagesPill();
        }
      },
      [currentUserId, scrollDelayed, showNewMessagesPill],
    );
    // The log mounts with its first page already in it, so only messages
    // added afterwards are announced; older pages are kept quiet
    const ariaLive = useLogLive(loadingOlder);

    // Use shared notification handlers for common notification types
    const { handleNotification: handleCommonNotifications } =
      useNotificationHandlers({
        channelId,
        setMessages,
      });

    // Subscribe to notifications via context. Browser notifications aren't
    // shown here: BrowserNotificationsListener (App) shows them on every page.
    const handleNotification = useCallback(
      (data: NotificationData) => {
        // Handle common notification types (edit, delete, reactions, thread replies)
        handleCommonNotifications(data);

        if (data.type === "connected" || data.type === "reconnected") {
          cableConnectsRef.current++;
          catchUpRef.current();
          return;
        }

        // Only handle messages for the current channel and root messages,
        // or replies also sent to the channel
        if (
          data.channel_id === channelId &&
          data.message &&
          (!data.message.thread_root_id || data.message.also_in_channel)
        ) {
          if (hasNewerRef.current) {
            // Your own message should be in view, so go to the newest page
            if (data.message.user_id === currentUserId) {
              jumpToLatestRef.current();
            }
            markAsRead(channelId);
            return;
          }
          // Check if message already exists (avoid duplicates)
          setMessages((prev) => {
            const exists = prev.some((m) => m.id === data.message!.id);
            if (exists) {
              return prev;
            }
            // Add new message to the end (newest messages are at the bottom)
            return [...prev, data.message as MessageType];
          });
          // Scroll to it, or show the pill when scrolled up
          followNewest(data.message as MessageType);

          // Mark channel as read when receiving messages while viewing it
          markAsRead(channelId);
        }
      },
      [
        channelId,
        handleCommonNotifications,
        followNewest,
        markAsRead,
        setMessages,
        currentUserId,
      ],
    );

    // Subscribe to notifications
    useNotificationSubscription(handleNotification);

    // Your messages on their way (PCORE-874): shown after the loaded ones
    // until the server has them
    const pendingSends = usePendingMessages(
      pendingConversation("channel", channelId),
    );
    const pendingCountRef = useRef(pendingSends.length);
    useEffect(() => {
      if (pendingSends.length > pendingCountRef.current) scrollDelayed(100);
      pendingCountRef.current = pendingSends.length;
    }, [pendingSends.length, scrollDelayed]);
    // The POST's reply, for when the cable is down and its broadcast
    // doesn't come
    useEffect(
      () =>
        onPendingMessageSent(
          pendingConversation("channel", channelId),
          (message) => {
            if (hasNewerRef.current) {
              jumpToLatestRef.current();
              return;
            }
            setMessages((prev) =>
              prev.some((m) => m.id === message.id) ? prev : [...prev, message],
            );
            followNewest(message);
          },
        ),
      [channelId, setMessages, followNewest],
    );

    // "Mark unread": the divider moves above the message, and
    // the channel stays unread while it is open
    const handleMarkUnread = async (messageId: number) => {
      try {
        await markUnread(channelId, messageId);
        setUnreadDivider({
          messageId,
          above: false,
          newestId: messages[messages.length - 1]?.id,
        });
      } catch (error) {
        if (!reportChannelNotFound(error, channelId)) {
          handleApiError(error, "Failed to mark unread. Please try again.");
        }
      }
    };

    const applyEdit = (updatedMessage: MessageType) =>
      setMessages((prev) =>
        prev.map((message) =>
          message.id === updatedMessage.id ? updatedMessage : message,
        ),
      );

    // On a phone the channel's composer edits the message, elsewhere the
    // edit dialog (PCORE-764)
    const editMessage = (message: MessageType) => {
      if (
        editsInComposer() &&
        startComposerEdit(composerKey("channel", channelId), {
          message,
          onSaved: applyEdit,
        })
      ) {
        return;
      }
      setEditingMessage(message);
    };

    const editLastOwnMessage = () => {
      const message = findLastEditableMessage(messages, currentUserId);
      if (!message) return false;
      containerRef.current
        ?.querySelector<HTMLElement>(`[data-message-id="${message.id}"]`)
        ?.scrollIntoView?.({ block: "nearest" });
      editMessage(message);
      return true;
    };

    // ↑/↓ between the messages, Esc back to the channel's composer
    const focusLatestMessage = useMessageRovingFocus(containerRef, {
      getComposer: () =>
        document.querySelector<HTMLElement>(
          'trix-editor[input^="message_content_"]',
        ),
      listKey: listMounted,
    });

    // Expose openThread, editLastOwnMessage, reactToLatestMessage and
    // focusLatestMessage via ref
    useImperativeHandle(ref, () => ({
      openThread: handleViewThread,
      editLastOwnMessage,
      reactToLatestMessage: (returnFocusTo: HTMLElement) =>
        openReactionPickerOnLatest(
          containerRef.current,
          messages,
          returnFocusTo
        ),
      focusLatestMessage,
    }));

    // Handle opening thread panel. linkedReplyId (a message link to a reply)
    // loads the replies from that one onwards, however far back it is.
    const handleViewThread = async (
      messageId: number,
      linkedReplyId?: number,
    ) => {
      const requestId = ++threadRequestRef.current;
      try {
        // Ensure asset cookie is set before loading thread (which includes root message and replies)
        // This prevents race conditions where images fail to load
        await issueAssetCookie();
        const sentAtConnects = cableConnectsRef.current;
        // The thread endpoint returns the root message itself, so this works even
        // when the root is older than the loaded page of channel messages
        const response = linkedReplyId
          ? await messagesService.thread(channelId, messageId, {
              around: linkedReplyId,
            })
          : await messagesService.thread(channelId, messageId);
        if (requestId !== threadRequestRef.current) return;
        if (response.success && response.root_message && response.replies) {
          if (!linkedReplyId && currentUserId !== undefined) {
            cacheThread(currentUserId, channelId, {
              rootMessage: response.root_message,
              replies: response.replies,
              hasMore: response.has_more,
              olderReplyCount: response.older_reply_count ?? 0,
              syncedAt: response.synced_at,
            });
          }
          // Update context state
          openThread(channelId, response.root_message.id);

          // Set thread panel state to trigger portal render
          setThreadPanelState({
            rootMessage: response.root_message,
            replies: response.replies,
            hasMoreReplies: response.has_more,
            oldestReplyId: response.oldest_id,
            olderReplyCount: response.older_reply_count ?? 0,
            firstNewReplyId: response.first_new_reply_id ?? null,
            syncedAt: response.synced_at,
            catchUpOnOpen: sentAtConnects !== cableConnectsRef.current,
          });
        }
      } catch (error) {
        if (
          !reportChannelNotFound(
            error,
            channelId,
            "That thread is no longer available."
          )
        ) {
          console.error("Failed to open thread:", error);
          if (requestId === threadRequestRef.current) {
            openCachedThread(messageId);
          }
        }
      }
    };

    // Offline: the thread as it was last opened here, which catches up once
    // the connection is back (PCORE-879)
    const openCachedThread = (messageId: number) => {
      const cached =
        currentUserId === undefined
          ? undefined
          : readCachedThread(currentUserId, channelId, messageId);
      if (!cached) return;
      openThread(channelId, cached.rootMessage.id);
      setThreadPanelState({
        rootMessage: cached.rootMessage,
        replies: cached.replies,
        hasMoreReplies: cached.hasMore,
        oldestReplyId: cached.replies[0]?.id,
        olderReplyCount: cached.olderReplyCount,
        firstNewReplyId: null,
        syncedAt: cached.syncedAt,
        catchUpOnOpen: true,
      });
    };

    // Open the thread from the URL. This lives here rather than in the page so it
    // runs once the list is mounted, which on a hard reload is only after the
    // channel has loaded.
    useEffect(() => {
      if (threadRootId) {
        handleViewThread(threadRootId, linkedMessageId);
      }
    }, [channelId, threadRootId]);

    // Handle closing thread panel
    const handleCloseThread = useCallback(() => {
      if (!threadPanelState) return;
      // Drop any thread request still in flight
      threadRequestRef.current++;

      // Update context state
      closeThread();

      // Reset margin immediately before removing the panel
      const messagesEl = document.getElementById("messages");
      if (messagesEl) {
        messagesEl.style.marginRight = "";
        messagesEl.style.transition = "";
      }

      // Remove highlight from root message
      const rootMessageElement = document.querySelector(
        `[data-message-id="${threadPanelState.rootMessage.id}"]`,
      );
      if (rootMessageElement) {
        rootMessageElement.classList.remove("bg-gray-200");
        rootMessageElement.removeAttribute("data-thread-highlight");
      }

      // Clear thread panel state
      setThreadPanelState(null);
    }, [threadPanelState, closeThread]);

    // Cleanup thread panel on unmount
    useEffect(() => {
      return () => {
        closeThread();
      };
    }, [closeThread]);

    const loadMessages = async (beforeId?: number) => {
      const requestId = loadRequestRef.current;
      try {
        // Ensure asset cookie is set before loading messages with attachments
        // This prevents race conditions where images fail to load
        if (!beforeId) {
          // Only fetch cookie on initial load, not when loading older messages
          await issueAssetCookie();
        }
        if (!beforeId) loadSentAtConnectsRef.current = cableConnectsRef.current;
        const response = await messagesService.index(channelId, beforeId);
        if (requestId !== loadRequestRef.current) return;
        if (response.messages) {
          if (beforeId) {
            const container = containerRef.current;
            if (container) {
              prependScrollRef.current = {
                height: container.scrollHeight,
                top: container.scrollTop,
              };
            }
            // Prepend older messages
            setMessages((prev) => [...response.messages!, ...prev]);
          } else {
            // Initial load
            setMessages((prev) => withLiveMessages(response.messages!, prev));
            syncedAtRef.current = response.synced_at;
          }
          setHasMore(response.has_more);
          if (response.oldest_id) {
            setOldestId(response.oldest_id);
          }
        }
      } catch (error) {
        if (!reportChannelNotFound(error, channelId)) {
          console.error("Failed to load messages:", error);
          if (!beforeId && requestId === loadRequestRef.current) {
            showCachedMessages();
          }
        }
      } finally {
        if (requestId === loadRequestRef.current) {
          setLoading(false);
          loadingOlderRef.current = false;
          setLoadingOlder(false);
        }
      }
    };

    // Opening a message link: load the history around the message instead
    // of the newest page. A missing message falls back to the newest page.
    // "Jump to date" loads the history around the first message on or after
    // a day the same way (an empty channel has no target).
    // Restoring a channel's view (restore) loads the history around its
    // message the same way, without highlighting it; if that fails, the
    // channel opens on the newest page as usual.
    const loadAround = async (target: number | Date, restore = false) => {
      const requestId = loadRequestRef.current;
      try {
        await issueAssetCookie();
        loadSentAtConnectsRef.current = cableConnectsRef.current;
        const response =
          typeof target === "number"
            ? await messagesService.around(channelId, target)
            : await messagesService.aroundDate(channelId, formatISO(target));
        if (requestId !== loadRequestRef.current) return;
        if (response.messages) {
          const loaded = response.messages;
          setMessages((prev) =>
            response.has_newer ? loaded : withLiveMessages(loaded, prev),
          );
          syncedAtRef.current = response.synced_at;
          setHasMore(response.has_more);
          setOldestId(response.oldest_id);
          setHasNewer(!!response.has_newer);
          const targetId =
            response.target_id ?? (typeof target === "number" ? target : null);
          setLinkTarget(
            targetId === null || restore
              ? null
              : {
                  id: targetId,
                  threadRootId: response.target_thread_root_id ?? undefined,
                },
          );
        }
      } catch (error) {
        if (requestId !== loadRequestRef.current) return;
        if (restore) {
          setRestoredView(null);
        } else if (
          !reportChannelNotFound(
            error,
            channelId,
            "That message is no longer available.",
          )
        ) {
          console.error("Failed to load the linked message:", error);
        }
        await loadMessages();
      } finally {
        if (requestId === loadRequestRef.current) setLoading(false);
      }
    };

    // Opened offline, or the newest page failed to load: the messages last
    // seen here (PCORE-879). The cable's catch-up, once it connects, adds
    // what was posted since and applies the edits and deletes, as after any
    // reconnect.
    const showCachedMessages = () => {
      const cached =
        currentUserId === undefined
          ? undefined
          : readCachedConversation(currentUserId, channelId);
      if (!cached || cached.messages.length === 0) return;
      setMessages((prev) => (prev.length > 0 ? prev : cached.messages));
      syncedAtRef.current ??= cached.syncedAt;
      setHasMore(cached.hasMore);
      setOldestId(cached.messages[0].id);
      // Shown now, as a dead connection's request may hang for a while
      setLoading(false);
    };

    const reload = (target?: number | Date, restore?: ChannelView | null) => {
      loadRequestRef.current++;
      loadingOlderRef.current = false;
      prependScrollRef.current = null;
      setLoadingOlder(false);
      setPositioned(false);
      setLoading(true);
      setMessages([]);
      syncedAtRef.current = undefined;
      loadSentAtConnectsRef.current = null;
      setHasMore(true);
      setOldestId(undefined);
      setHasNewer(false);
      setLinkTarget(null);
      setRestoredView(restore ?? null);
      setUnreadDivider(null);
      setUnreadPlaced(false);
      followingRef.current = true;
      hideNewMessagesPill();
      if (target) {
        loadAround(target);
      } else if (restore) {
        loadAround(restore.anchorId, true);
      } else {
        if (typeof navigator !== "undefined" && navigator.onLine === false) {
          showCachedMessages();
        }
        loadMessages();
      }
    };
    const jumpToLatest = () => {
      reload();
      onJumpToLatest?.();
    };
    jumpToLatestRef.current = jumpToLatest;
    // Away from the newest messages: "Jump to present ↓" (PCORE-914)
    const stuckDay = useStuckDateDivider(containerRef, listMounted, messages);
    const jumpToPresentPill = useJumpToPresentPill(containerRef, {
      listMounted,
      hasNewer,
      newItemsPillVisible: newMessagesPill.visible,
      loadNewest: jumpToLatest,
    });
    // A date divider's menu: null is "Most recent". Like jumpToLatest it
    // drops ?message=, as the list leaves the linked message.
    const jumpToDate = (date: Date | null) => {
      if (!date) {
        jumpToLatest();
        return;
      }
      reload(date);
      onJumpToLatest?.();
    };

    // The cable reconnected: add the messages posted while it was down, and
    // apply the edits and deletes made meanwhile to the loaded ones. More
    // than a page of either loads the newest page instead, as a gap would be
    // left otherwise. Away from the newest page, "Jump to present" stays and
    // only the loaded messages are updated.
    const catchUp = async () => {
      if (loading) return;
      const requestId = loadRequestRef.current;
      const awayFromNewest = hasNewerRef.current;
      const newestId = messages.reduce((max, m) => Math.max(max, m.id), 0);
      const oldestLoadedId = messages.reduce(
        (min, m) => Math.min(min, m.id),
        newestId,
      );
      const changedSince = syncedAtRef.current;
      if (awayFromNewest && !changedSince) return;
      try {
        const response = await messagesService.after(
          channelId,
          newestId,
          changedSince
            ? { changedSince, changedFromId: oldestLoadedId }
            : undefined,
        );
        if (requestId !== loadRequestRef.current) return;
        if (!awayFromNewest && (response.has_more || response.changed_has_more)) {
          reload();
          return;
        }
        if (response.synced_at) syncedAtRef.current = response.synced_at;
        const changed = new Map(
          (response.changed ?? []).map((m) => [m.id, m]),
        );
        const missed = awayFromNewest ? [] : (response.messages ?? []);
        if (missed.length === 0 && changed.size === 0) return;
        setMessages((prev) => {
          const seen = new Set(prev.map((m) => m.id));
          const added = missed.filter((m) => !seen.has(m.id));
          const updated =
            changed.size === 0
              ? prev
              : prev.map((m) => changed.get(m.id) ?? m);
          return added.length === 0 ? updated : [...updated, ...added];
        });
        if (missed.length > 0) {
          followNewest(missed[missed.length - 1]);
          markAsRead(channelId);
        }
      } catch (error) {
        if (!reportChannelNotFound(error, channelId)) {
          console.error("Failed to load missed messages:", error);
        }
      }
    };
    catchUpRef.current = catchUp;

    // The cable subscribed (or came back) while the history was being read,
    // and catchUp skipped it then: whatever was broadcast between that read
    // and the subscription reached no one. Usually the cable is subscribed
    // before the request goes out, and this costs nothing.
    useEffect(() => {
      const sentAt = loadSentAtConnectsRef.current;
      if (loading || sentAt === null) return;
      loadSentAtConnectsRef.current = null;
      if (sentAt !== cableConnectsRef.current) catchUp();
    }, [loading]);

    useEffect(() => {
      // Closing a linked reply's thread drops ?message= from the URL; keep
      // the history that is in view rather than jumping to the newest page
      if (loadedChannelRef.current === channelId && !linkedMessageId) return;
      loadedChannelRef.current = channelId;
      // Back to a channel opened earlier in this session: where you left it,
      // unless it has unread messages or you left it at the bottom
      reload(
        linkedMessageId,
        viewToRestore(channelId, {
          linkedMessageId,
          unreadCount: unreadCountsRef.current?.[channelId],
        }),
      );
    }, [channelId, linkedMessageId]);

    // The newest page as shown is kept for opening offline (PCORE-879): a
    // moment after it changes, and when the channel is left. Older pages
    // and a message link's history are not the newest.
    const snapshotRef = useRef<(() => void) | null>(null);
    useEffect(() => {
      if (loading || hasNewer || messages.length === 0) return;
      if (currentUserId === undefined) return;
      const save = () => {
        snapshotRef.current = null;
        cacheConversationMessages(
          currentUserId,
          channelId,
          messages,
          hasMore,
          syncedAtRef.current,
        );
      };
      snapshotRef.current = save;
      const timer = window.setTimeout(save, 1000);
      return () => window.clearTimeout(timer);
    }, [loading, hasNewer, messages, hasMore, channelId, currentUserId]);
    useEffect(
      () => () => {
        snapshotRef.current?.();
      },
      [channelId],
    );

    // Scroll to the linked message and highlight it. A reply is highlighted
    // in its thread, which opens here unless the thread URL already opened it.
    useEffect(() => {
      if (pending || !linkTarget) return;
      const { id, threadRootId: targetRootId } = linkTarget;
      if (!targetRootId) {
        return highlightMessage(id, () => containerRef.current);
      }
      containerRef.current
        ?.querySelector<HTMLElement>(`[data-message-id="${targetRootId}"]`)
        ?.scrollIntoView?.({ block: "center" });
      if (targetRootId !== threadRootId) {
        handleViewThread(targetRootId, id);
      }
      return highlightMessage(id);
    }, [pending, linkTarget]);

    // Place the "New messages" divider before the first unread message,
    // loading older pages up to it (UNREAD_LOAD_CAP at most). A message link
    // opens on its message instead. A layout effect, so the list is
    // positioned before it is first painted.
    useLayoutEffect(() => {
      if (loading || unreadPlaced || !readStateReady) return;
      if (loadingOlderRef.current) return;
      const newestId = messages[messages.length - 1]?.id;
      const firstUnread = linkTarget
        ? ({ kind: "none" } as const)
        : findFirstUnread(messages, lastReadAt, currentUserId, hasMore);
      if (firstUnread.kind === "older" && messages.length < UNREAD_LOAD_CAP) {
        loadingOlderRef.current = true;
        setLoadingOlder(true);
        loadMessages(oldestId);
        return;
      }
      if (firstUnread.kind === "older") {
        setUnreadDivider({ messageId: messages[0].id, above: true, newestId });
      } else if (firstUnread.kind === "found") {
        setUnreadDivider({
          messageId: firstUnread.messageId,
          above: false,
          newestId,
        });
      }
      setUnreadPlaced(true);
    }, [loading, unreadPlaced, readStateReady, loadingOlder, messages]);

    // Position the freshly loaded history before the sentinel is shown: at
    // the bottom, at the "New messages" divider, at the linked message
    // (the highlight effect then centers it again once a thread panel has
    // rendered), or where you left the channel
    useLayoutEffect(() => {
      if (loading || positioned || !unreadPlaced) return;
      const container = containerRef.current;
      const divider = container?.querySelector<HTMLElement>(
        "[data-unread-divider]",
      );
      if (container && linkTarget) {
        const anchorId = linkTarget.threadRootId ?? linkTarget.id;
        container
          .querySelector<HTMLElement>(`[data-message-id="${anchorId}"]`)
          ?.scrollIntoView?.({ block: "center" });
      } else if (container && divider) {
        container.scrollTop +=
          divider.getBoundingClientRect().top -
          container.getBoundingClientRect().top -
          unreadDividerOffset(container);
      } else if (container && restoredView) {
        if (!applyChannelView(container, restoredView)) {
          container.scrollTop = container.scrollHeight;
        }
        followingRef.current = isNearBottom(container);
      } else if (container) {
        container.scrollTop = container.scrollHeight;
      }
      setPositioned(true);
      setPositionedChannelId(channelId);
    }, [loading, positioned, unreadPlaced, linkTarget, restoredView]);
    useChannelViewMemory(containerRef, channelId, {
      active: listMounted && positioned && positionedChannelId === channelId,
      hasNewer,
    });

    // inView is only updated when the observer next fires, so right after a
    // page is prepended it is still true; check where the sentinel is now
    const sentinelNearView = () => {
      const sentinel = sentinelElementRef.current;
      const container = containerRef.current;
      if (!sentinel || !container) return false;
      return (
        sentinel.getBoundingClientRect().bottom >=
        container.getBoundingClientRect().top - SENTINEL_MARGIN_PX
      );
    };

    // Load the previous page when the top sentinel scrolls into view
    useEffect(() => {
      if (
        inView &&
        sentinelNearView() &&
        hasMore &&
        oldestId &&
        positioned &&
        !loading &&
        !loadingOlderRef.current
      ) {
        loadingOlderRef.current = true;
        setLoadingOlder(true);
        loadMessages(oldestId);
      }
    }, [inView, hasMore, loadingOlder, oldestId, loading, positioned, channelId]);

    // Keep the same messages in view after older ones are prepended above them
    useLayoutEffect(() => {
      const saved = prependScrollRef.current;
      const container = containerRef.current;
      if (!saved || !container) return;
      prependScrollRef.current = null;
      container.scrollTop = saved.top + container.scrollHeight - saved.height;
    }, [messages]);

    // Scroll to bottom on initial load and when a message is added at the
    // bottom, not when older ones are prepended; a message link scrolls to
    // its message, and unread messages open on the divider. Scrolled up, a
    // new message shows the pill instead.
    const newestMessageId = messages[messages.length - 1]?.id;
    useEffect(() => {
      if (newestMessageId === undefined || loading || linkTarget) return;
      if (restoredView) return;
      if (!unreadPlaced || unreadDivider?.newestId === newestMessageId) return;
      followNewest(messages[messages.length - 1]);
    }, [
      newestMessageId,
      loading,
      linkTarget,
      restoredView,
      unreadPlaced,
      unreadDivider,
      followNewest,
    ]);

    if (pending) {
      return (
        <div className="flex-1 overflow-y-auto flex items-center justify-center">
          <LoadingSpinner text="Loading messages..." fullScreen />
        </div>
      );
    }

    if (messages.length === 0) {
      if (intro || pendingSends.length > 0) {
        return (
          <div className="flex-1 overflow-y-auto overflow-x-hidden flex flex-col justify-end">
            {intro}
            <PendingMessageRows pending={pendingSends} />
          </div>
        );
      }
      return (
        <div className="flex-1 overflow-y-auto  flex items-center justify-center">
          <div className="text-center py-12">
            <p className="text-gray-500 text-lg">
              No messages yet. Start the conversation!
            </p>
          </div>
        </div>
      );
    }

    // Worked out over the whole list on each render, so a live message
    // joins the group above it and a prepended page the group below it
    const grouping = groupMessages(messages, {
      breakBeforeId: unreadDivider?.messageId,
    });
    // Messages from the divider on; unknown when the first unread one is
    // older than the loaded history ("New messages above")
    const dividerIndex = unreadDivider
      ? messages.findIndex((m) => m.id === unreadDivider.messageId)
      : -1;
    // Runs of messages from one day, each under its date divider. A message
    // without a valid date joins the day before it
    const days: { date: Date | null; key: string; from: number; to: number }[] =
      [];
    messages.forEach((message, i) => {
      if (i === 0 || startsDay(messages[i - 1], message)) {
        const date = startsDay(messages[i - 1], message)
          ? new Date(message.created_at)
          : null;
        days.push({
          date,
          key: date ? toDateInputValue(date) : `from-${message.id}`,
          from: i,
          to: i + 1,
        });
      } else {
        days[days.length - 1].to = i + 1;
      }
    });
    const unreadJumpLabel = unreadJumpPillLabel(
      dividerIndex < 0 || unreadDivider?.above
        ? null
        : messages.length - dividerIndex,
    );

    return (
      <>
        {unreadJumpPill.visible && (
          // Over the start of the list, under the header and connection strip
          <NewItemsPill
            placement="top"
            data-unread-jump-pill
            aria-label={`Jump to ${unreadJumpLabel.toLowerCase()}`}
            onClick={unreadJumpPill.jumpToDivider}
          >
            ↑ {unreadJumpLabel}
          </NewItemsPill>
        )}
        <div
          ref={containerRef}
          className="flex-1 overflow-y-auto overflow-x-hidden bg-white"
          id="messages"
          role="log"
          aria-label={ariaLabel}
          aria-live={ariaLive}
        >
          {hasMore && positioned && (
            <div
              ref={setSentinelRef}
              data-testid="older-messages-sentinel"
              className="min-h-px py-2 text-center text-xs text-gray-500"
            >
              {loadingOlder && "Loading older messages..."}
            </div>
          )}
          {!hasMore && intro}
          <div>
            {days.map(({ date, key, from, to }) => (
              // A day's section bounds its sticky divider, so the next
              // day's pushes it away (PCORE-926)
              <div key={key} data-day={key}>
                {date && (
                  <DateDivider
                    date={date}
                    onJump={jumpToDate}
                    stuck={stuckDay === toDateInputValue(date)}
                    belowTopPill={unreadJumpPill.visible}
                  />
                )}
                {messages.slice(from, to).map((message, j) => {
                  const i = from + j;
                  return (
                    <Fragment key={message.id}>
                      {unreadDivider?.messageId === message.id && (
                        <UnreadDividerLine
                          label={
                            unreadDivider.above ? "New messages above" : "New messages"
                          }
                        />
                      )}
                      <Message
                        message={message}
                        currentUserId={currentUserId}
                        isOrganizationOwner={isOrganizationOwner}
                        isContinuation={grouping[i].isContinuation}
                        hasContinuation={grouping[i].hasContinuation}
                        onViewThread={handleViewThread}
                        onImageClick={(images, index) =>
                          setSelectedImage({ images, index })
                        }
                        onEdit={(messageId) => {
                          const messageToEdit = messages.find(
                            (m) => m.id === messageId,
                          );
                          if (messageToEdit) {
                            editMessage(messageToEdit);
                          }
                        }}
                        onDelete={async (messageId) => {
                          try {
                            await deleteMessage(messageId);
                          } catch (error) {
                            if (!reportChannelNotFound(error, channelId)) {
                              handleApiError(
                                error,
                                "Failed to delete message. Please try again.",
                              );
                            }
                          }
                        }}
                        onMarkUnread={handleMarkUnread}
                        onReact={async (messageId, emoji) => {
                          try {
                            await toggleReaction(messageId, emoji);
                          } catch (error) {
                            if (!reportChannelNotFound(error, channelId)) {
                              console.error("Failed to toggle reaction:", error);
                            }
                          }
                        }}
                      />
                      <UnresolvedMentionsNotice messageId={message.id} />
                    </Fragment>
                  );
                })}
              </div>
            ))}
          </div>
          {!hasNewer && <PendingMessageRows pending={pendingSends} />}
          {editingMessage && currentOrganization && (
            <MessageEditDialog
              message={editingMessage}
              channelId={channelId}
              organizationId={currentOrganization.id}
              isOpen={!!editingMessage}
              onClose={() => setEditingMessage(null)}
              onSave={(updatedMessage) => {
                applyEdit(updatedMessage);
                setEditingMessage(null);
              }}
            />
          )}
          <ImageDialog
            images={selectedImage?.images ?? null}
            startIndex={selectedImage?.index}
            onClose={() => setSelectedImage(null)}
          />
        </div>

        {newMessagesPill.visible && (
          // Over the end of the list, just above the composer
          <NewItemsPill
            data-new-messages-pill
            onClick={newMessagesPill.jumpToNewest}
          >
            New messages ↓
          </NewItemsPill>
        )}
        {jumpToPresentPill.visible && (
          <NewItemsPill
            data-jump-to-present-pill
            onClick={jumpToPresentPill.jumpToPresent}
          >
            Jump to present ↓
          </NewItemsPill>
        )}

        {/* Thread panel - rendered via portal to document.body */}
        {threadPanelState &&
          createPortal(
            <ThreadPanel
              channelId={channelId}
              rootMessage={threadPanelState.rootMessage}
              replies={threadPanelState.replies}
              hasMoreReplies={threadPanelState.hasMoreReplies}
              oldestReplyId={threadPanelState.oldestReplyId}
              olderReplyCount={threadPanelState.olderReplyCount}
              firstNewReplyId={threadPanelState.firstNewReplyId}
              syncedAt={threadPanelState.syncedAt}
              catchUpOnOpen={threadPanelState.catchUpOnOpen}
              currentUserId={currentUserId}
              currentUserPhotoUrl={currentUser?.photo_url}
              organizationId={currentOrganization?.id || 0}
              channelLabel={threadChannelLabel}
              alsoSendLabel={alsoSendLabel}
              repliesClosedNote={repliesClosedNote}
              onSearch={onSearchFromThread}
              onClose={handleCloseThread}
              onReplyAdded={() => {
                // Don't update reply count here - let the WebSocket notification handle it
                // This prevents double-counting when the sender adds a reply
                // The WebSocket notification will update the count for all users consistently
              }}
            />,
            document.body,
          )}
      </>
    );
  },
);
