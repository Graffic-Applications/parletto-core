import React, {
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useCallback,
} from "react";
import {
  pendingConversation,
  usePendingMessages,
} from "../../../lib/pendingMessages";
import { useNavigate, useParams } from "react-router-dom";
import { Message } from "../../../types";
import { messagesService } from "../../../lib/services/messages";
import { ImageDialog, type ViewerImage } from "../../dialogs/ImageDialog";
import { MessageEditDialog } from "../../dialogs/MessageEditDialog";
import {
  composerKey,
  editsInComposer,
  startComposerEdit,
} from "../../../lib/hooks/useComposerEdit";
import {
  useNotificationSubscription,
  NotificationData,
} from "../../../contexts/NotificationsContext";
import { useMessages, useNotificationHandlers } from "../../../lib/hooks";
import { useThreadPanelResize } from "../../../lib/hooks/useThreadPanelResize";
import { useThreadPanelUrl } from "../../../lib/hooks/useThreadPanelUrl";
import { useCloseOnBack } from "../../../lib/hooks/useCloseOnBack";
import { useThreadPanelEscape } from "../../../lib/hooks/useThreadPanelEscape";
import { usePaneShortcuts } from "../../../lib/hooks/useNavigationShortcuts";
import { useKeepAtBottom } from "../../../lib/hooks/useKeepAtBottom";
import {
  isNearBottom,
  useNewItemsPill,
} from "../../../lib/hooks/useNewItemsPill";
import { NewItemsPill } from "../NewItemsPill";
import { ThreadPanelHeader } from "./ThreadPanelHeader";
import { ConnectionBar } from "../../layout/ConnectionBar";
import { ThreadRepliesList } from "./ThreadRepliesList";
import { ThreadReplyForm } from "./ThreadReplyForm";
import { findLastEditableMessage } from "../../../lib/utils/editLastMessage";
import { openReactionPickerOnLatest } from "../../../lib/utils/reactToLatestMessage";
import { useMessageRovingFocus } from "../../../lib/hooks/useMessageRovingFocus";
import { ChannelPreviewContext } from "../../../contexts/ChannelPreviewContext";

// The newest reply's id, or the root's when there are none (replies come after it)
const newestReplyId = (replies: Message[], rootId: number) =>
  replies.reduce((max, reply) => Math.max(max, reply.id), rootId);

// Whether the app navigated here from an earlier page in this tab. React
// Router numbers its history entries; a page loaded from its URL is entry 0,
// and a reload keeps the number.
const hasEarlierAppEntry = () => {
  const idx = (window.history.state as { idx?: unknown } | null)?.idx;
  return typeof idx === "number" && idx > 0;
};

interface ThreadPanelProps {
  channelId: number;
  rootMessage: Message;
  replies: Message[];
  // Older replies remain before oldestReplyId (the thread loads newest first)
  hasMoreReplies?: boolean;
  oldestReplyId?: number | null;
  // How many replies before oldestReplyId aren't deleted
  olderReplyCount?: number;
  // The first reply you had not seen when the thread opened, read before
  // the panel marks it read: the "New replies" divider goes before it
  firstNewReplyId?: number | null;
  // The server's time before it read the replies (the thread's synced_at)
  syncedAt?: string;
  // The cable subscribed while the thread was being read: replies and edits
  // broadcast before that reached no one, so fetch them once it opens
  catchUpOnOpen?: boolean;
  currentUserId?: number;
  currentUserPhotoUrl?: string;
  organizationId: number;
  // Phones: the conversation under "Thread" in the header ("#general", or
  // the DM person's name); tapping it goes to the channel
  channelLabel?: string;
  // Label of the composer's "Also send to #channel" checkbox; none without it
  alsoSendLabel?: string;
  // Shown instead of the reply form when the channel is archived
  repliesClosedNote?: string;
  onClose: () => void;
  onReplyAdded?: (message: Message) => void;
  // Phones: the header's Search button
  onSearch?: () => void;
}

export const ThreadPanel: React.FC<ThreadPanelProps> = ({
  channelId,
  rootMessage,
  replies: initialReplies,
  hasMoreReplies = false,
  oldestReplyId = null,
  olderReplyCount: initialOlderReplyCount = 0,
  firstNewReplyId = null,
  syncedAt,
  catchUpOnOpen = false,
  currentUserId,
  currentUserPhotoUrl,
  organizationId,
  channelLabel,
  alsoSendLabel,
  repliesClosedNote,
  onClose,
  onReplyAdded,
  onSearch,
}) => {
  const navigate = useNavigate();
  const { organizationId: urlOrganizationId } = useParams<{
    organizationId?: string;
  }>();
  const panelRef = useRef<HTMLDivElement>(null);
  const repliesContainerRef = useRef<HTMLDivElement>(null);
  useKeepAtBottom(repliesContainerRef);
  // "New replies" when someone else replies while you read older ones
  const newRepliesPill = useNewItemsPill(repliesContainerRef, isNearBottom);
  const { hide: hideNewRepliesPill } = newRepliesPill;
  const formRef = useRef<HTMLFormElement>(null);
  const {
    messages: replies,
    setMessages: setReplies,
    editingMessage,
    setEditingMessage,
    deleteMessage: deleteReply,
    updateMessage,
  } = useMessages({
    initialMessages: initialReplies,
    channelId,
    currentUserId,
    onDeleteMode: "remove",
  });
  const [selectedImage, setSelectedImage] = useState<{
    images: ViewerImage[];
    index: number;
  } | null>(null);
  const rootMessageElementRef = useRef<HTMLElement | null>(null);
  // The root as last read: the thread's opening snapshot, then each read's
  // root_message, so another person's edit of it shows here too
  const [root, setRoot] = useState(rootMessage);
  // A deleted root takes no new replies; its existing replies stay readable
  const [rootDeleted, setRootDeleted] = useState(!!rootMessage.deleted);
  const isMobile = window.innerWidth < 768;
  // A thread in a channel previewed before joining is read-only
  const readOnly = useContext(ChannelPreviewContext);

  const [hasMore, setHasMore] = useState(hasMoreReplies);
  const [oldestId, setOldestId] = useState(oldestReplyId);
  const [olderCount, setOlderCount] = useState(initialOlderReplyCount);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const olderRequestRef = useRef(0);
  const prependScrollRef = useRef<{ height: number; top: number } | null>(
    null
  );
  // The newest reply read from the server, where live replies are fetched
  // from. Your own replies, added by the form, don't move it, so a reply
  // posted just before yours is still fetched.
  const newestIdRef = useRef(newestReplyId(initialReplies, rootMessage.id));
  const newerRequestRef = useRef(0);
  const newerFetchingRef = useRef(false);
  const newerPendingRef = useRef(false);
  // A reconnect asked for a catch-up of edits and deletes too
  const catchUpPendingRef = useRef(false);
  // Edits and deletes of the loaded replies are at or after this; only the
  // thread's first read and a full catch-up move it
  const syncedAtRef = useRef(syncedAt);
  const repliesRef = useRef(replies);
  repliesRef.current = replies;
  // Set when a thread's replies are put in the panel: it opens on the newest
  // reply, or on "New replies" when that would be above the view. A linked
  // reply is centered by its highlight afterwards.
  const openScrollRef = useRef(true);
  // Set when live replies are added while you were at the newest one
  const followScrollRef = useRef(false);

  // useMessages only reads initialMessages on mount; when another thread is
  // opened into this panel, replace the replies with the new thread's
  useEffect(() => {
    // On mount they are in place already, and positioned
    if (repliesRef.current !== initialReplies) openScrollRef.current = true;
    followScrollRef.current = false;
    hideNewRepliesPill();
    setReplies(initialReplies);
    setHasMore(hasMoreReplies);
    setOldestId(oldestReplyId);
    setOlderCount(initialOlderReplyCount);
    setLoadingOlder(false);
    olderRequestRef.current++;
    newestIdRef.current = newestReplyId(initialReplies, rootMessage.id);
    newerRequestRef.current++;
    newerFetchingRef.current = false;
    newerPendingRef.current = false;
    catchUpPendingRef.current = false;
    syncedAtRef.current = syncedAt;
  }, [
    initialReplies,
    hasMoreReplies,
    oldestReplyId,
    initialOlderReplyCount,
    syncedAt,
    setReplies,
    hideNewRepliesPill,
  ]);

  // Replies edited or deleted since they loaded, as they are now: a deleted
  // one becomes its tombstone, as in the channel
  const applyChanged = useCallback(
    (changed: Message[] | undefined) => {
      if (!changed || changed.length === 0) return;
      const byId = new Map(changed.map((m) => [m.id, m]));
      setReplies((prev) => prev.map((m) => byId.get(m.id) ?? m));
    },
    [setReplies]
  );

  // The root as a read returned it, edited or deleted since it loaded
  const applyRoot = useCallback(
    (latest: Message | undefined) => {
      if (!latest || latest.id !== rootMessage.id) return;
      setRoot(latest);
      if (latest.deleted) setRootDeleted(true);
    },
    [rootMessage.id]
  );

  // Replies about to be added: when you were at the newest one, the panel
  // scrolls on to them once they render, as the channel does. Otherwise
  // they would land below the fold and look as if they never came. Scrolled
  // up to older replies, you stay put and get the "New replies" pill for
  // someone else's reply (your own were sent from here, or elsewhere by you).
  const { show: showNewRepliesPill } = newRepliesPill;
  const followNewReplies = useCallback(
    (incoming: Message[]) => {
      const container = repliesContainerRef.current;
      if (!container) return;
      const seen = new Set(repliesRef.current.map((m) => m.id));
      const added = incoming.filter((m) => !seen.has(m.id));
      if (added.length === 0) return;
      if (isNearBottom(container)) {
        followScrollRef.current = true;
      } else if (added.some((m) => m.user_id !== currentUserId)) {
        showNewRepliesPill();
      }
    },
    [currentUserId, showNewRepliesPill]
  );

  // A reply in this thread. The notification doesn't carry the
  // message, so fetch the replies after the newest one here. One fetch at a
  // time: a reply arriving meanwhile fetches again once it's done.
  const loadNewerReplies = useCallback(async () => {
    if (newerFetchingRef.current) {
      newerPendingRef.current = true;
      return;
    }
    const requestId = newerRequestRef.current;
    newerFetchingRef.current = true;
    try {
      let more = true;
      while (more) {
        newerPendingRef.current = false;
        // After a reconnect, also the edits and deletes of the loaded
        // replies made while the cable was down
        const changedSince = catchUpPendingRef.current
          ? syncedAtRef.current
          : undefined;
        catchUpPendingRef.current = false;
        const loaded = repliesRef.current;
        const changes =
          changedSince && loaded.length > 0
            ? {
                changedSince,
                changedFromId: loaded.reduce(
                  (min, m) => Math.min(min, m.id),
                  newestIdRef.current
                ),
              }
            : undefined;
        const response = await messagesService.thread(
          channelId,
          rootMessage.id,
          { afterId: newestIdRef.current, changes }
        );
        if (requestId !== newerRequestRef.current) return;
        applyRoot(response.root_message);
        if (changes && response.changed_has_more) {
          // More of them than one read returns: load the newest page
          // again, as the channel does
          const page = await messagesService.thread(channelId, rootMessage.id);
          if (requestId !== newerRequestRef.current) return;
          applyRoot(page.root_message);
          olderRequestRef.current++;
          setLoadingOlder(false);
          setReplies(page.replies);
          setHasMore(page.has_more);
          setOldestId(page.oldest_id);
          setOlderCount(page.older_reply_count ?? 0);
          newestIdRef.current = newestReplyId(page.replies, rootMessage.id);
          syncedAtRef.current = page.synced_at;
          more = newerPendingRef.current;
          continue;
        }
        if (changes) {
          if (response.synced_at) syncedAtRef.current = response.synced_at;
          applyChanged(response.changed);
        }
        if (response.newest_id) newestIdRef.current = response.newest_id;
        followNewReplies(response.replies);
        setReplies((prev) => {
          const seen = new Set(prev.map((m) => m.id));
          const added = response.replies.filter((m) => !seen.has(m.id));
          if (added.length === 0) return prev;
          return [...prev, ...added].sort((a, b) => a.id - b.id);
        });
        more = response.has_more || newerPendingRef.current;
      }
    } catch (error) {
      console.error("Failed to load new replies:", error);
    } finally {
      if (requestId === newerRequestRef.current) {
        newerFetchingRef.current = false;
      }
    }
  }, [
    channelId,
    rootMessage.id,
    setReplies,
    applyChanged,
    applyRoot,
    followNewReplies,
  ]);

  // Runs after the effect above has reset the panel for the opened thread
  useEffect(() => {
    if (!catchUpOnOpen) return;
    catchUpPendingRef.current = true;
    loadNewerReplies();
  }, [initialReplies, catchUpOnOpen, loadNewerReplies]);

  // Another person (or you elsewhere) edited or deleted a loaded reply. The
  // notification doesn't carry the reply, so read just its id range.
  const loadChangedReply = useCallback(
    async (replyId: number) => {
      const changedSince = syncedAtRef.current;
      if (!changedSince || !repliesRef.current.some((m) => m.id === replyId)) {
        return;
      }
      const requestId = newerRequestRef.current;
      try {
        const response = await messagesService.thread(
          channelId,
          rootMessage.id,
          {
            afterId: replyId,
            changes: { changedSince, changedFromId: replyId },
            limit: 1,
          }
        );
        if (requestId !== newerRequestRef.current) return;
        applyChanged(response.changed);
      } catch (error) {
        console.error("Failed to load the changed reply:", error);
      }
    },
    [channelId, rootMessage.id, applyChanged]
  );

  const loadOlderReplies = useCallback(async () => {
    if (!oldestId || loadingOlder) return;
    const requestId = ++olderRequestRef.current;
    setLoadingOlder(true);
    try {
      const response = await messagesService.thread(channelId, rootMessage.id, {
        beforeId: oldestId,
      });
      if (requestId !== olderRequestRef.current) return;
      const container = repliesContainerRef.current;
      if (container) {
        prependScrollRef.current = {
          height: container.scrollHeight,
          top: container.scrollTop,
        };
      }
      setReplies((prev) => {
        const seen = new Set(prev.map((m) => m.id));
        return [...response.replies.filter((m) => !seen.has(m.id)), ...prev];
      });
      setHasMore(response.has_more);
      setOldestId(response.oldest_id);
      setOlderCount(response.older_reply_count ?? 0);
    } catch (error) {
      console.error("Failed to load older replies:", error);
    } finally {
      if (requestId === olderRequestRef.current) setLoadingOlder(false);
    }
  }, [channelId, rootMessage.id, oldestId, loadingOlder, setReplies]);

  // Keep the replies in view where they were once older ones are prepended
  useLayoutEffect(() => {
    const saved = prependScrollRef.current;
    const container = repliesContainerRef.current;
    if (!saved || !container) return;
    prependScrollRef.current = null;
    container.scrollTop = saved.top + (container.scrollHeight - saved.height);
  }, [replies]);

  // Open the thread on its newest reply, or with "New replies" at the top
  // when there are more of them than fit; follow live replies from there
  useLayoutEffect(() => {
    const container = repliesContainerRef.current;
    if (!container) return;
    if (openScrollRef.current) {
      openScrollRef.current = false;
      container.scrollTop = container.scrollHeight;
      const divider = container.querySelector<HTMLElement>(
        "[role='separator'][aria-label='New replies']"
      );
      if (divider) {
        const above =
          divider.getBoundingClientRect().top -
          container.getBoundingClientRect().top;
        if (above < 0) container.scrollTop += above;
      }
    } else if (followScrollRef.current) {
      followScrollRef.current = false;
      container.scrollTop = container.scrollHeight;
    }
  }, [replies]);

  useEffect(() => {
    setRoot(rootMessage);
    setRootDeleted(!!rootMessage.deleted);
  }, [rootMessage]);

  const { panelWidth } = useThreadPanelResize({ panelRef, isMobile });
  const pushedThreadUrlRef = useThreadPanelUrl({
    channelId,
    rootMessageId: rootMessage.id,
  });

  const channelPath = urlOrganizationId
    ? `/organizations/${urlOrganizationId}/channels/${channelId}`
    : `/channels/${channelId}`;

  // Back (the phone header's button, or Android's) goes back to wherever the
  // thread was opened from: the channel's history entry when opening the
  // thread pushed the thread's, or the page before it (Threads, Mentions,
  // Saved, the channel) when a link navigated here. A thread opened from its
  // URL (a deep link, a notification) replaces it with the channel instead,
  // as there is nothing to go back to.
  const handleBack = useCallback(() => {
    if (pushedThreadUrlRef.current || hasEarlierAppEntry()) {
      window.history.back();
    } else {
      navigate(channelPath, { replace: true });
      onClose();
    }
  }, [pushedThreadUrlRef, navigate, channelPath, onClose]);

  // The channel under "Thread" goes to the channel, wherever the thread was
  // opened from: back when opening the thread pushed its URL over the
  // channel's, otherwise the thread's entry becomes the channel's
  const handleOpenChannel = useCallback(() => {
    if (pushedThreadUrlRef.current) {
      window.history.back();
    } else {
      navigate(channelPath, { replace: true });
      onClose();
    }
  }, [pushedThreadUrlRef, navigate, channelPath, onClose]);

  // The browser's back button, or the app's below, leaves the thread's URL:
  // close the thread with it
  useEffect(() => {
    const threadPath = `/channels/${channelId}/threads/${rootMessage.id}`;
    const handlePopState = () => {
      if (!window.location.pathname.endsWith(threadPath)) onClose();
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [channelId, rootMessage.id, onClose]);

  // The app's back button closes the thread first
  useCloseOnBack(true, handleBack);
  // Escape and the close button put focus back on what opened the thread
  const closePanel = useThreadPanelEscape(panelRef, onClose);
  // Mod+. closes it the same way, unless a dialog (the details) is open
  usePaneShortcuts({ closePane: closePanel });

  // Mark thread as read when panel opens
  useEffect(() => {
    messagesService.markRead(channelId, rootMessage.id).catch(console.error);
  }, [channelId, rootMessage.id]);

  // Highlight root message in main view
  useEffect(() => {
    const messageElement = document.querySelector(
      `[data-message-id="${rootMessage.id}"]`
    );
    if (messageElement) {
      rootMessageElementRef.current = messageElement as HTMLElement;
      messageElement.classList.add("bg-gray-200");
      messageElement.setAttribute("data-thread-highlight", "true");
    }

    return () => {
      if (rootMessageElementRef.current) {
        rootMessageElementRef.current.classList.remove("bg-gray-200");
        rootMessageElementRef.current.removeAttribute("data-thread-highlight");
      }
    };
  }, [rootMessage.id]);

  // Use shared notification handlers for reaction and link preview updates
  const { handleReactionUpdate, handleLinkPreview } = useNotificationHandlers({
    channelId,
    setMessages: setReplies,
  });

  // Handle WebSocket notifications for thread replies via context subscription
  const handleNotification = useCallback(
    (data: NotificationData) => {
      // Handle reaction updates (for replies and root message)
      handleReactionUpdate(data);
      handleLinkPreview(data);

      // The root's faces, as the channel's copy of it has them, after a
      // reply arrives or is deleted
      const repliers = data.repliers;
      if (
        (data.type === "thread_reply" ||
          data.type === "own_thread_reply" ||
          data.type === "message_delete") &&
        data.channel_id === channelId &&
        data.root_message_id === rootMessage.id &&
        Array.isArray(repliers)
      ) {
        setRoot((prev) => ({ ...prev, repliers }));
      }

      if (
        data.type === "message_delete" &&
        data.channel_id === channelId &&
        data.message_id === rootMessage.id
      ) {
        setRootDeleted(true);
      }

      // Another person (or you elsewhere) edited or deleted the root. Any
      // thread read returns it, so read the replies after the newest one:
      // usually none, and any that are new belong in the panel anyway.
      if (
        (data.type === "message_edit" || data.type === "message_delete") &&
        data.channel_id === channelId &&
        data.message_id === rootMessage.id
      ) {
        loadNewerReplies();
      }

      if (
        (data.type === "message_edit" || data.type === "message_delete") &&
        data.channel_id === channelId &&
        data.message_id &&
        data.message_id !== rootMessage.id
      ) {
        loadChangedReply(data.message_id);
      }

      // Everyone with the thread open gets one of these for a reply in it,
      // from a person or a bot, whether they wrote in the thread or not.
      // After the cable reconnects, fetch the replies posted while it was
      // down, and the edits and deletes made meanwhile. The same once the
      // first subscription is confirmed: the thread was read before it.
      if (data.type === "connected" || data.type === "reconnected") {
        catchUpPendingRef.current = true;
        loadNewerReplies();
      } else if (
        (data.type === "thread_reply" ||
          data.type === "own_thread_reply" ||
          data.type === "channel_reply") &&
        data.channel_id === channelId &&
        data.root_message_id === rootMessage.id
      ) {
        loadNewerReplies();
      }

      // Handle new thread replies (specific to ThreadPanel)
      if (
        data.type === "new_message" &&
        data.channel_id === channelId &&
        data.message &&
        data.message.thread_root_id === rootMessage.id
      ) {
        followNewReplies([data.message as Message]);
        // Check if message already exists (avoid duplicates)
        setReplies((prev) => {
          const exists = prev.some((m) => m.id === data.message!.id);
          if (exists) {
            return prev;
          }
          return [...prev, data.message as Message];
        });
      }
    },
    [
      channelId,
      rootMessage.id,
      handleReactionUpdate,
      handleLinkPreview,
      setReplies,
      loadNewerReplies,
      loadChangedReply,
      followNewReplies,
    ]
  );

  // Subscribe to notifications via context
  useNotificationSubscription(handleNotification);

  const applyEdit = useCallback(
    (updatedMessage: Message) => {
      // A reply, or else the root message
      if (updatedMessage.thread_root_id === rootMessage.id) {
        updateMessage(updatedMessage.id, updatedMessage);
      } else if (updatedMessage.id === rootMessage.id) {
        setRoot(updatedMessage);
      }
    },
    [rootMessage.id, updateMessage]
  );

  // On a phone the thread's composer edits the message, elsewhere the edit
  // dialog (PCORE-764)
  const editMessage = useCallback(
    (message: Message) => {
      if (
        editsInComposer() &&
        startComposerEdit(composerKey("thread", rootMessage.id), {
          message,
          onSaved: applyEdit,
        })
      ) {
        return;
      }
      setEditingMessage(message);
    },
    [rootMessage.id, applyEdit, setEditingMessage]
  );

  const handleEdit = useCallback(
    (messageId: number) => {
      const messageToEdit =
        root.id === messageId
          ? root
          : replies.find((m) => m.id === messageId);
      if (messageToEdit) {
        editMessage(messageToEdit);
      }
    },
    [root, replies, editMessage]
  );

  const pendingReplies = usePendingMessages(
    pendingConversation("thread", rootMessage.id)
  );

  // ArrowUp in the empty reply form: edit your newest loaded reply
  const handleEditLast = useCallback(() => {
    const reply = findLastEditableMessage(replies, currentUserId);
    if (!reply) return false;
    repliesContainerRef.current
      ?.querySelector<HTMLElement>(`[data-message-id="${reply.id}"]`)
      ?.scrollIntoView?.({ block: "nearest" });
    editMessage(reply);
    return true;
  }, [replies, currentUserId, editMessage]);

  // Cmd/Ctrl+Shift+\ in the reply form: react to the newest reply, or
  // the thread's first message before there are any
  const handleReactLatest = useCallback(
    (returnFocusTo: HTMLElement) =>
      openReactionPickerOnLatest(
        repliesContainerRef.current,
        [root, ...replies],
        returnFocusTo
      ),
    [root, replies]
  );

  // Shift+Tab in the reply form: ↑/↓ between the root and its replies, Esc
  // back to the reply form; ↑ onto the root loads older replies
  const handleFocusMessages = useMessageRovingFocus(repliesContainerRef, {
    getComposer: () =>
      formRef.current?.querySelector<HTMLElement>("trix-editor") ?? null,
    onReachStart:
      hasMore && oldestId ? () => void loadOlderReplies() : undefined,
  });

  return (
    <div
      ref={panelRef}
      data-thread-panel
      className={
        // bottom: above the keyboard in iOS Safari (keyboardInset.ts)
        "fixed inset-0 bottom-[var(--keyboard-inset,0px)] left-0 w-full md:right-0 md:left-auto md:w-auto p-safe md:pl-0 bg-white shadow-2xl md:border-l border-gray-200 flex flex-col z-50 overflow-hidden"
      }
      style={isMobile ? {} : { width: `${panelWidth}px` }}
    >
      <div
        data-thread-panel-resizer
        className="hidden md:block absolute left-0 top-0 h-full cursor-col-resize hover:bg-parletto-plum/30 z-10"
        style={{
          pointerEvents: "auto",
          width: "4px",
          marginLeft: "-2px",
          touchAction: "none",
        }}
      />

      <ThreadPanelHeader
        onClose={closePanel}
        onBack={handleBack}
        channelLabel={channelLabel}
        onOpenChannel={handleOpenChannel}
        isMobile={isMobile}
        onSearch={onSearch}
        root={rootDeleted ? undefined : root}
        currentUserId={currentUserId}
      />
      {/* A computer shows the channel's, beside the panel */}
      <ConnectionBar className="md:hidden" />

      <ThreadRepliesList
        rootMessage={root}
        replies={replies}
        channelId={channelId}
        currentUserId={currentUserId}
        currentUserPhotoUrl={currentUserPhotoUrl}
        organizationId={organizationId}
        repliesContainerRef={repliesContainerRef}
        onImageClick={(images, index) =>
          setSelectedImage({ images, index })
        }
        onEdit={handleEdit}
        deleteReply={deleteReply}
        onLoadOlder={hasMore && oldestId ? loadOlderReplies : undefined}
        olderReplyCount={hasMore ? olderCount : 0}
        loadingOlder={loadingOlder}
        firstNewReplyId={firstNewReplyId}
        pending={pendingReplies}
      />

      {newRepliesPill.visible && (
        // Over the end of the replies, just above the composer
        <NewItemsPill data-new-replies-pill onClick={newRepliesPill.jumpToNewest}>
          New replies ↓
        </NewItemsPill>
      )}

      {readOnly ? null : repliesClosedNote ? (
        <p
          data-testid="thread-closed-note"
          className="border-t border-gray-200 px-4 py-3 text-sm text-gray-500 shrink-0"
        >
          {repliesClosedNote}
        </p>
      ) : rootDeleted ? (
        <p
          data-testid="thread-closed-note"
          className="border-t border-gray-200 px-4 py-3 text-sm text-gray-500 shrink-0"
        >
          This message was deleted, so the thread is closed to new replies.
        </p>
      ) : (
        <ThreadReplyForm
          channelId={channelId}
          rootMessageId={rootMessage.id}
          organizationId={organizationId}
          userId={currentUserId}
          formRef={formRef}
          repliesContainerRef={repliesContainerRef}
          onReplyAdded={onReplyAdded || (() => {})}
          setReplies={setReplies}
          onEditLast={handleEditLast}
          onReactLatest={handleReactLatest}
          onFocusMessages={handleFocusMessages}
          alsoSendLabel={alsoSendLabel}
        />
      )}

      <ImageDialog
        images={selectedImage?.images ?? null}
        startIndex={selectedImage?.index}
        onClose={() => setSelectedImage(null)}
      />
      {editingMessage && (
        <MessageEditDialog
          message={editingMessage}
          channelId={channelId}
          organizationId={organizationId}
          isOpen={!!editingMessage}
          onClose={() => setEditingMessage(null)}
          onSave={(updatedMessage) => {
            applyEdit(updatedMessage);
            setEditingMessage(null);
          }}
        />
      )}
    </div>
  );
};
