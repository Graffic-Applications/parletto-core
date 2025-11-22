import {
  useCallback,
  useEffect,
  useRef,
  useState,
  forwardRef,
  useImperativeHandle,
} from "react";
import { createRoot, Root } from "react-dom/client";
import { useInView } from "react-intersection-observer";
import { Message } from "./Message";
import { ThreadPanel } from "./ThreadPanel";
import { messagesService } from "../../lib/services/messages";
import { Message as MessageType } from "../../types";
import {
  useNotificationsChannel,
  NotificationData,
  useBrowserNotifications,
} from "../../lib/hooks";
import { MessageEditDialog } from "../modals/MessageEditDialog";
import { ImageDialog } from "../modals/ImageDialog";
import { useOrganization } from "../../contexts/OrganizationContext";
import { organizationsService } from "../../lib/services/organizations";
import { useAuth } from "../../contexts/AuthContext";
import { AuthProvider } from "../../contexts/AuthContext";
import { OrganizationProvider } from "../../contexts/OrganizationContext";
import { useThreadPanel } from "../../contexts/ThreadPanelContext";

interface MessageListProps {
  channelId: number;
  currentUserId?: number;
  onMessageClick?: (messageId: number) => void;
}

export interface MessageListHandle {
  openThread: (messageId: number) => void;
}

export const MessageList = forwardRef<MessageListHandle, MessageListProps>(
  ({ channelId, currentUserId, onMessageClick }, ref) => {
    const [messages, setMessages] = useState<MessageType[]>([]);
    const [hasMore, setHasMore] = useState(true);
    const [oldestId, setOldestId] = useState<number | undefined>();
    const [loading, setLoading] = useState(true);
    const [loadingOlder, setLoadingOlder] = useState(false);
    const [editingMessage, setEditingMessage] = useState<MessageType | null>(
      null
    );
    const [selectedImageUrl, setSelectedImageUrl] = useState<string | null>(
      null
    );
    const containerRef = useRef<HTMLDivElement>(null);
    const { ref: topSentinelRef, inView } = useInView({
      threshold: 0,
      rootMargin: "80px",
    });
    const { currentOrganization } = useOrganization();
    const [isOrganizationOwner, setIsOrganizationOwner] = useState(false);
    const { user: currentUser } = useAuth();
    const { openThread, closeThread } = useThreadPanel();

    const markAsReadRef = useRef<((channelId: number) => void) | null>(null);
    const threadPanelRootRef = useRef<Root | null>(null);
    const threadPanelContainerRef = useRef<HTMLDivElement | null>(null);

    const scrollToBottom = () => {
      if (containerRef.current) {
        containerRef.current.scrollTop = containerRef.current.scrollHeight;
      }
    };

    // Handle browser notifications
    const { handleBrowserNotification } = useBrowserNotifications();

    const handleMessageNotification = useCallback(
      (data: NotificationData) => {
        // Show browser notifications for relevant types
        handleBrowserNotification(data);

        // Forward notifications to thread panel if it exists
        const threadPanelHandler = (window as any)
          .__threadPanelNotificationHandler;
        if (threadPanelHandler) {
          threadPanelHandler(data);
        }

        // Handle message edit updates
        if (
          data.type === "message_edit" &&
          data.channel_id === channelId &&
          data.message_id
        ) {
          // Reload the message to get updated content
          messagesService
            .index(channelId)
            .then((response) => {
              if (response.messages) {
                const updatedMessage = response.messages.find(
                  (m) => m.id === data.message_id
                );
                if (updatedMessage) {
                  setMessages((prev) => {
                    return prev.map((message) => {
                      if (message.id === data.message_id) {
                        return updatedMessage;
                      }
                      return message;
                    });
                  });
                }
              }
            })
            .catch((error) => {
              console.error("Failed to reload message after edit:", error);
            });
          return;
        }

        // Handle thread reply notifications (update reply count on root message)
        if (
          (data.type === "own_thread_reply" || data.type === "thread_reply") &&
          data.channel_id === channelId &&
          data.root_message_id &&
          data.replies_count !== undefined
        ) {
          setMessages((prev) => {
            return prev.map((message) => {
              if (message.id === data.root_message_id) {
                // Update reply count for this root message
                return {
                  ...message,
                  reply_count: data.replies_count as number,
                };
              }
              return message;
            });
          });
          return;
        }

        // Handle thread unread counts notifications (update unread badge on root message)
        if (
          data.type === "thread_unread_counts" &&
          data.channel_id === channelId &&
          data.root_message_id !== undefined &&
          data.unread_count !== undefined
        ) {
          setMessages((prev) => {
            return prev.map((message) => {
              if (message.id === data.root_message_id) {
                // Update thread unread count for this root message
                // Set to undefined if 0 to ensure badge doesn't show
                return {
                  ...message,
                  thread_unread_count:
                    (data.unread_count as number) > 0
                      ? (data.unread_count as number)
                      : undefined,
                  // Also update reply_count if provided (in case it arrives before thread_reply)
                  ...(data.replies_count !== undefined && {
                    reply_count: data.replies_count as number,
                  }),
                };
              }
              return message;
            });
          });
          return;
        }

        // Handle reaction updates
        if (
          data.type === "reaction_update" &&
          data.channel_id === channelId &&
          data.message_id
        ) {
          setMessages((prev) => {
            return prev.map((message) => {
              if (message.id === data.message_id) {
                // Update reactions for this message
                return {
                  ...message,
                  reactions: (data.reactions as MessageType["reactions"]) || [],
                };
              }
              return message;
            });
          });
          return;
        }

        // Handle message delete updates
        if (
          data.type === "message_delete" &&
          data.channel_id === channelId &&
          data.message_id
        ) {
          // Reload the message to get updated deleted state
          messagesService
            .index(channelId)
            .then((response) => {
              if (response.messages) {
                const updatedMessage = response.messages.find(
                  (m) => m.id === data.message_id
                );
                if (updatedMessage) {
                  setMessages((prev) => {
                    return prev.map((message) => {
                      if (message.id === data.message_id) {
                        return updatedMessage;
                      }
                      return message;
                    });
                  });
                }
              }
            })
            .catch((error) => {
              console.error("Failed to reload message after delete:", error);
            });
          return;
        }

        // Only handle messages for the current channel and root messages (not thread replies)
        if (
          data.channel_id === channelId &&
          data.message &&
          !data.message.thread_root_id
        ) {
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
          setTimeout(scrollToBottom, 100);

          // Mark channel as read when receiving messages while viewing it
          // This prevents unread badges from appearing when actively viewing the channel
          // For own_message, this keeps the last_read_at timestamp current
          // For new_message/mention, this prevents the unread count from incrementing
          if (markAsReadRef.current) {
            markAsReadRef.current(channelId);
          }
        }
      },
      [channelId, handleBrowserNotification]
    );

    const { markAsRead } = useNotificationsChannel(
      currentUserId,
      handleMessageNotification
    );

    // Store markAsRead in ref so it can be accessed in the callback
    markAsReadRef.current = markAsRead;

    // Expose openThread method via ref
    useImperativeHandle(ref, () => ({
      openThread: handleViewThread,
    }));

    // Handle opening thread panel
    const handleViewThread = async (messageId: number) => {
      try {
        const response = await messagesService.thread(channelId, messageId);
        if (response.success && response.root_message && response.replies) {
          // Remove existing thread panel if any
          if (threadPanelContainerRef.current) {
            threadPanelContainerRef.current.remove();
            threadPanelContainerRef.current = null;
            threadPanelRootRef.current = null;
          }

          // Update context state
          openThread(channelId, response.root_message.id);

          // Create container for thread panel
          const container = document.createElement("div");
          container.setAttribute("data-thread-panel-root", "true");
          document.body.appendChild(container);
          threadPanelContainerRef.current = container;

          // Create React root and render ThreadPanel
          const root = createRoot(container);
          threadPanelRootRef.current = root;

          root.render(
            <AuthProvider>
              <OrganizationProvider>
                <ThreadPanel
                  channelId={channelId}
                  rootMessage={response.root_message}
                  replies={response.replies}
                  currentUserId={currentUserId}
                  currentUserPhotoUrl={currentUser?.photo_url}
                  organizationId={currentOrganization?.id || 0}
                  onClose={() => {
                    // Update context state
                    closeThread();

                    // Reset margin immediately before removing the panel
                    const messages = document.getElementById("messages");
                    if (messages) {
                      messages.style.marginRight = "";
                      messages.style.transition = "";
                    }

                    // Remove highlight from root message
                    const rootMessageElement = document.querySelector(
                      `[data-message-id="${response.root_message.id}"]`
                    );
                    if (rootMessageElement) {
                      rootMessageElement.classList.remove("bg-gray-200");
                      rootMessageElement.removeAttribute(
                        "data-thread-highlight"
                      );
                    }

                    // Clean up and remove panel
                    if (threadPanelContainerRef.current) {
                      threadPanelContainerRef.current.remove();
                      threadPanelContainerRef.current = null;
                      threadPanelRootRef.current = null;
                    }
                  }}
                  onReplyAdded={(message) => {
                    // Don't update reply count here - let the WebSocket notification handle it
                    // This prevents double-counting when the sender adds a reply
                    // The WebSocket notification will update the count for all users consistently
                  }}
                />
              </OrganizationProvider>
            </AuthProvider>
          );
        }
      } catch (error) {
        console.error("Failed to open thread:", error);
      }
    };

    // Cleanup thread panel on unmount
    useEffect(() => {
      return () => {
        if (threadPanelContainerRef.current) {
          threadPanelContainerRef.current.remove();
          threadPanelContainerRef.current = null;
          threadPanelRootRef.current = null;
        }
        // Update context state on unmount
        closeThread();
      };
    }, [closeThread]);

    const loadMessages = async (beforeId?: number) => {
      try {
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
        console.error("Failed to load messages:", error);
      } finally {
        setLoading(false);
        setLoadingOlder(false);
      }
    };

    useEffect(() => {
      setLoading(true);
      setMessages([]);
      setHasMore(true);
      setOldestId(undefined);
      loadMessages();
    }, [channelId]);

    // Check if user is organization owner
    useEffect(() => {
      const checkOwnership = async () => {
        if (!currentOrganization) {
          setIsOrganizationOwner(false);
          return;
        }

        try {
          const response = await organizationsService.show(
            currentOrganization.id
          );
          setIsOrganizationOwner(response.organization.user_role === "owner");
        } catch (error) {
          console.error("Failed to check ownership:", error);
          setIsOrganizationOwner(false);
        }
      };

      checkOwnership();
    }, [currentOrganization]);

    useEffect(() => {
      if (inView && hasMore && !loadingOlder && oldestId) {
        setLoadingOlder(true);
        loadMessages(oldestId);
      }
    }, [inView, hasMore, loadingOlder, oldestId, channelId]);

    useEffect(() => {
      // Scroll to bottom on initial load
      if (messages.length > 0 && !loading) {
        setTimeout(scrollToBottom, 100);
      }
    }, [messages.length, loading]);

    if (loading) {
      return (
        <div className="flex-1 overflow-y-auto bg-gray-50 flex items-center justify-center">
          <div className="text-gray-500">Loading messages...</div>
        </div>
      );
    }

    if (messages.length === 0) {
      return (
        <div className="flex-1 overflow-y-auto bg-gray-50 flex items-center justify-center">
          <div className="text-center py-12">
            <p className="text-gray-500 text-lg">
              No messages yet. Start the conversation!
            </p>
          </div>
        </div>
      );
    }

    return (
      <div
        ref={containerRef}
        className="flex-1 overflow-y-auto bg-gray-50"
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
                const messageToEdit = messages.find((m) => m.id === messageId);
                if (messageToEdit) {
                  setEditingMessage(messageToEdit);
                }
              }}
              onDelete={async (messageId) => {
                try {
                  const message = messages.find((m) => m.id === messageId);
                  if (!message) return;
                  const response = await messagesService.delete(
                    message.channel_id,
                    messageId
                  );
                  // Update the message state instead of removing it
                  // The message will be updated via WebSocket notification
                  // But we can optimistically update it here
                  setMessages((prev) => {
                    return prev.map((m) => {
                      if (m.id === messageId) {
                        return {
                          ...m,
                          deleted: true,
                          deleted_at: new Date().toISOString(),
                        };
                      }
                      return m;
                    });
                  });
                } catch (error) {
                  console.error("Failed to delete message:", error);
                  alert("Failed to delete message. Please try again.");
                }
              }}
              onReact={async (messageId, emoji) => {
                try {
                  const message = messages.find((m) => m.id === messageId);
                  if (!message) return;

                  const hasReacted = message.reactions?.some(
                    (r) =>
                      r.emoji === emoji &&
                      r.users.some((u) => u.id === currentUserId)
                  );

                  if (hasReacted) {
                    await messagesService.removeReaction(
                      message.channel_id,
                      messageId,
                      emoji
                    );
                  } else {
                    await messagesService.addReaction(
                      message.channel_id,
                      messageId,
                      emoji
                    );
                  }
                  // The websocket will update the UI automatically
                } catch (error) {
                  console.error("Failed to toggle reaction:", error);
                }
              }}
            />
          ))}
        </div>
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
    );
  }
);
