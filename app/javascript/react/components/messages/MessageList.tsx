import {
  useCallback,
  useEffect,
  useRef,
  useState,
  forwardRef,
  useImperativeHandle,
} from "react";
import { createPortal } from "react-dom";
import { useInView } from "react-intersection-observer";
import { Message } from "./Message";
import { ThreadPanel } from "./ThreadPanel/ThreadPanel";
import { messagesService } from "../../lib/services/messages";
import { Message as MessageType } from "../../types";
import {
  useNotifications,
  useNotificationSubscription,
  NotificationData,
} from "../../contexts/NotificationsContext";
import {
  useBrowserNotifications,
  useOrganizationRole,
  useMessages,
  useNotificationHandlers,
} from "../../lib/hooks";
import { MessageEditDialog } from "../dialogs/MessageEditDialog";
import { ImageDialog } from "../dialogs/ImageDialog";
import { useOrganization } from "../../contexts/OrganizationContext";
import { useAuth } from "../../contexts/AuthContext";
import { useThreadPanel } from "../../contexts/ThreadPanelContext";
import { LoadingSpinner } from "../ui";
import { handleApiError } from "../../lib/utils/errorHandling";
import { reportChannelNotFound } from "../../lib/utils/channelAccess";
import { useScrollToBottom } from "../../lib/utils/scrollUtils";
import { highlightMessage } from "../../lib/utils/messageLinks";

interface MessageListProps {
  channelId: number;
  currentUserId?: number;
  // Thread root from the URL; its panel is opened on mount and whenever it changes
  threadRootId?: number;
  // Message from a message link (?message=:id): the history around it is
  // loaded and it is scrolled to and highlighted
  linkedMessageId?: number;
  onMessageClick?: (messageId: number) => void;
}

export interface MessageListHandle {
  openThread: (messageId: number) => void;
}

interface LinkTarget {
  id: number;
  // Set when the linked message is a reply
  threadRootId?: number;
}

interface ThreadPanelState {
  rootMessage: MessageType;
  replies: MessageType[];
}

export const MessageList = forwardRef<MessageListHandle, MessageListProps>(
  ({ channelId, currentUserId, threadRootId, linkedMessageId }, ref) => {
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
    // After opening a message link the loaded history can stop short of the
    // newest message. Live messages aren't appended then, as they would
    // leave a gap; "Jump to latest" loads the newest page instead.
    const [hasNewer, setHasNewer] = useState(false);
    const hasNewerRef = useRef(false);
    hasNewerRef.current = hasNewer;
    const [linkTarget, setLinkTarget] = useState<LinkTarget | null>(null);
    const loadedChannelRef = useRef<number | undefined>(undefined);
    const jumpToLatestRef = useRef<() => void>(() => {});
    const [selectedImageUrl, setSelectedImageUrl] = useState<string | null>(
      null,
    );
    const [threadPanelState, setThreadPanelState] =
      useState<ThreadPanelState | null>(null);

    const containerRef = useRef<HTMLDivElement>(null);
    // Incremented on every thread open so a slow response can't replace a newer thread
    const threadRequestRef = useRef(0);
    const { ref: topSentinelRef, inView } = useInView({
      threshold: 0,
      rootMargin: "80px",
    });
    const { currentOrganization } = useOrganization();
    const { data: userRole } = useOrganizationRole();
    const isOrganizationOwner = userRole === "owner";
    const { user: currentUser, issueAssetCookie } = useAuth();
    const { openThread, closeThread } = useThreadPanel();
    const { markAsRead } = useNotifications();
    const { scrollDelayed } = useScrollToBottom(containerRef);

    // Handle browser notifications
    const { handleBrowserNotification } = useBrowserNotifications();

    // Use shared notification handlers for common notification types
    const { handleNotification: handleCommonNotifications } =
      useNotificationHandlers({
        channelId,
        setMessages,
      });

    // Subscribe to notifications via context
    const handleNotification = useCallback(
      (data: NotificationData) => {
        // Show browser notifications for relevant types
        handleBrowserNotification(data);

        // Handle common notification types (edit, delete, reactions, thread replies)
        handleCommonNotifications(data);

        // Only handle messages for the current channel and root messages (not thread replies)
        if (
          data.channel_id === channelId &&
          data.message &&
          !data.message.thread_root_id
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
          // Scroll to bottom when new message arrives
          scrollDelayed(100);

          // Mark channel as read when receiving messages while viewing it
          markAsRead(channelId);
        }
      },
      [
        channelId,
        handleBrowserNotification,
        handleCommonNotifications,
        scrollDelayed,
        markAsRead,
        setMessages,
        currentUserId,
      ],
    );

    // Subscribe to notifications
    useNotificationSubscription(handleNotification);

    // Expose openThread method via ref
    useImperativeHandle(ref, () => ({
      openThread: handleViewThread,
    }));

    // Handle opening thread panel
    const handleViewThread = async (messageId: number) => {
      const requestId = ++threadRequestRef.current;
      try {
        // Ensure asset cookie is set before loading thread (which includes root message and replies)
        // This prevents race conditions where images fail to load
        await issueAssetCookie();
        // The thread endpoint returns the root message itself, so this works even
        // when the root is older than the loaded page of channel messages
        const response = await messagesService.thread(channelId, messageId);
        if (requestId !== threadRequestRef.current) return;
        if (response.success && response.root_message && response.replies) {
          // Update context state
          openThread(channelId, response.root_message.id);

          // Set thread panel state to trigger portal render
          setThreadPanelState({
            rootMessage: response.root_message,
            replies: response.replies,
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
        }
      }
    };

    // Open the thread from the URL. This lives here rather than in the page so it
    // runs once the list is mounted, which on a hard reload is only after the
    // channel has loaded.
    useEffect(() => {
      if (threadRootId) {
        handleViewThread(threadRootId);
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
      try {
        // Ensure asset cookie is set before loading messages with attachments
        // This prevents race conditions where images fail to load
        if (!beforeId) {
          // Only fetch cookie on initial load, not when loading older messages
          await issueAssetCookie();
        }
        const response = await messagesService.index(channelId, beforeId);
        if (response.messages) {
          if (beforeId) {
            // Prepend older messages
            setMessages((prev) => [...response.messages!, ...prev]);
          } else {
            // Initial load
            setMessages(response.messages);
          }
          setHasMore(response.has_more);
          if (response.oldest_id) {
            setOldestId(response.oldest_id);
          }
        }
      } catch (error) {
        if (!reportChannelNotFound(error, channelId)) {
          console.error("Failed to load messages:", error);
        }
      } finally {
        setLoading(false);
        setLoadingOlder(false);
      }
    };

    // Opening a message link: load the history around the message instead
    // of the newest page. A missing message falls back to the newest page.
    const loadAround = async (messageId: number) => {
      try {
        await issueAssetCookie();
        const response = await messagesService.around(channelId, messageId);
        if (response.messages) {
          setMessages(response.messages);
          setHasMore(response.has_more);
          setOldestId(response.oldest_id);
          setHasNewer(!!response.has_newer);
          setLinkTarget({
            id: response.target_id ?? messageId,
            threadRootId: response.target_thread_root_id ?? undefined,
          });
        }
      } catch (error) {
        if (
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
        setLoading(false);
      }
    };

    const reload = (messageId?: number) => {
      setLoading(true);
      setMessages([]);
      setHasMore(true);
      setOldestId(undefined);
      setHasNewer(false);
      setLinkTarget(null);
      if (messageId) {
        loadAround(messageId);
      } else {
        loadMessages();
      }
    };
    jumpToLatestRef.current = () => reload();

    useEffect(() => {
      // Closing a linked reply's thread drops ?message= from the URL; keep
      // the history that is in view rather than jumping to the newest page
      if (loadedChannelRef.current === channelId && !linkedMessageId) return;
      loadedChannelRef.current = channelId;
      reload(linkedMessageId);
    }, [channelId, linkedMessageId]);

    // Scroll to the linked message and highlight it. A reply is highlighted
    // in its thread, which opens here unless the thread URL already opened it.
    useEffect(() => {
      if (loading || !linkTarget) return;
      const { id, threadRootId: targetRootId } = linkTarget;
      if (!targetRootId) {
        return highlightMessage(id, () => containerRef.current);
      }
      containerRef.current
        ?.querySelector<HTMLElement>(`[data-message-id="${targetRootId}"]`)
        ?.scrollIntoView?.({ block: "center" });
      if (targetRootId !== threadRootId) {
        handleViewThread(targetRootId);
      }
      return highlightMessage(id);
    }, [loading, linkTarget]);

    useEffect(() => {
      if (inView && hasMore && !loadingOlder && oldestId) {
        setLoadingOlder(true);
        loadMessages(oldestId);
      }
    }, [inView, hasMore, loadingOlder, oldestId, channelId]);

    useEffect(() => {
      // Scroll to bottom on initial load; a message link scrolls to its message
      if (messages.length > 0 && !loading && !linkTarget) {
        scrollDelayed(100);
      }
    }, [messages.length, loading, linkTarget, scrollDelayed]);

    if (loading) {
      return (
        <div className="flex-1 overflow-y-auto flex items-center justify-center">
          <LoadingSpinner text="Loading messages..." fullScreen />
        </div>
      );
    }

    if (messages.length === 0) {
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

    return (
      <>
        <div
          ref={containerRef}
          className="flex-1 overflow-y-auto overflow-x-hidden bg-white"
          id="messages"
        >
          {loadingOlder && (
            <div
              ref={topSentinelRef}
              className="py-2 text-center text-xs text-gray-500"
            >
              Loading older messages...
            </div>
          )}
          <div>
            {messages.map((message) => (
              <Message
                key={message.id}
                message={message}
                currentUserId={currentUserId}
                isOrganizationOwner={isOrganizationOwner}
                onViewThread={handleViewThread}
                onImageClick={(imageUrl) => setSelectedImageUrl(imageUrl)}
                onEdit={(messageId) => {
                  const messageToEdit = messages.find(
                    (m) => m.id === messageId,
                  );
                  if (messageToEdit) {
                    setEditingMessage(messageToEdit);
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
            ))}
          </div>
          {hasNewer && (
            <div className="sticky bottom-0 flex justify-center py-2 pointer-events-none">
              <button
                type="button"
                onClick={() => reload()}
                className="pointer-events-auto rounded-full bg-parletto-plum px-4 py-1.5 text-sm font-medium text-off-white shadow-md hover:bg-parletto-plum/90 cursor-pointer"
              >
                Jump to latest messages
              </button>
            </div>
          )}
          {editingMessage && currentOrganization && (
            <MessageEditDialog
              message={editingMessage}
              channelId={channelId}
              organizationId={currentOrganization.id}
              isOpen={!!editingMessage}
              onClose={() => setEditingMessage(null)}
              onSave={(updatedMessage) => {
                setMessages((prev) => {
                  return prev.map((message) => {
                    if (message.id === updatedMessage.id) {
                      return updatedMessage;
                    }
                    return message;
                  });
                });
                setEditingMessage(null);
              }}
            />
          )}
          <ImageDialog
            imageUrl={selectedImageUrl}
            onClose={() => setSelectedImageUrl(null)}
          />
        </div>

        {/* Thread panel - rendered via portal to document.body */}
        {threadPanelState &&
          createPortal(
            <ThreadPanel
              channelId={channelId}
              rootMessage={threadPanelState.rootMessage}
              replies={threadPanelState.replies}
              currentUserId={currentUserId}
              currentUserPhotoUrl={currentUser?.photo_url}
              organizationId={currentOrganization?.id || 0}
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
