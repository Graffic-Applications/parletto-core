import React, { useCallback } from "react";
import { NotificationData } from "../../contexts/NotificationsContext";
import { Message } from "../../types";
import { messagesService } from "../services/messages";

/**
 * Options for notification handlers
 */
interface UseNotificationHandlersOptions<T extends Message> {
  channelId: number;
  setMessages: React.Dispatch<React.SetStateAction<T[]>>;
  /**
   * Optional filter to determine if a notification should be processed.
   * Return true to process, false to skip.
   */
  shouldProcess?: (data: NotificationData) => boolean;
}

/**
 * Handlers for common notification types that update message state.
 * Extracted to reduce duplication between MessageList and ThreadPanel.
 */
export const useNotificationHandlers = <T extends Message>({
  channelId,
  setMessages,
  shouldProcess,
}: UseNotificationHandlersOptions<T>) => {
  /**
   * Handle message edit notifications by reloading the message from the API:
   * the one message from that id on, so an older loaded message is found too
   */
  const handleMessageEdit = useCallback(
    (data: NotificationData) => {
      if (
        data.type === "message_edit" &&
        data.channel_id === channelId &&
        data.message_id &&
        (!shouldProcess || shouldProcess(data))
      ) {
        messagesService
          .after(channelId, data.message_id - 1, undefined, 1)
          .then((response) => {
            if (response.messages) {
              const updatedMessage = response.messages.find(
                (m) => m.id === data.message_id
              );
              if (updatedMessage) {
                setMessages((prev) => {
                  return prev.map((message) => {
                    if (message.id === data.message_id) {
                      return updatedMessage as T;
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
      }
    },
    [channelId, setMessages, shouldProcess]
  );

  /**
   * Handle message delete notifications by reloading the message from the API,
   * as for an edit
   */
  const handleMessageDelete = useCallback(
    (data: NotificationData) => {
      if (
        data.type === "message_delete" &&
        data.channel_id === channelId &&
        data.message_id &&
        (!shouldProcess || shouldProcess(data))
      ) {
        // A deleted reply's root may lose a face
        const repliers = data.repliers;
        if (data.root_message_id && Array.isArray(repliers)) {
          setMessages((prev) =>
            prev.map((message) =>
              message.id === data.root_message_id
                ? { ...message, repliers }
                : message
            )
          );
        }
        messagesService
          .after(channelId, data.message_id - 1, undefined, 1)
          .then((response) => {
            if (response.messages) {
              const updatedMessage = response.messages.find(
                (m) => m.id === data.message_id
              );
              if (updatedMessage) {
                setMessages((prev) => {
                  return prev.map((message) => {
                    if (message.id === data.message_id) {
                      return updatedMessage as T;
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
      }
    },
    [channelId, setMessages, shouldProcess]
  );

  /**
   * Handle reaction update notifications by updating reactions in state
   */
  const handleReactionUpdate = useCallback(
    (data: NotificationData) => {
      if (
        data.type === "reaction_update" &&
        data.channel_id === channelId &&
        data.message_id &&
        (!shouldProcess || shouldProcess(data))
      ) {
        setMessages((prev) => {
          return prev.map((message) => {
            if (message.id === data.message_id) {
              return {
                ...message,
                reactions: (data.reactions as Message["reactions"]) || [],
              };
            }
            return message;
          });
        });
      }
    },
    [channelId, setMessages, shouldProcess]
  );

  /**
   * Handle link preview notifications by setting (or clearing) the message's preview
   */
  const handleLinkPreview = useCallback(
    (data: NotificationData) => {
      if (
        data.type === "link_preview" &&
        data.channel_id === channelId &&
        data.message_id &&
        (!shouldProcess || shouldProcess(data))
      ) {
        setMessages((prev) => {
          return prev.map((message) => {
            if (message.id === data.message_id) {
              return {
                ...message,
                link_preview: data.link_preview ?? null,
                message_unfurl_url: data.message_unfurl_url ?? null,
              };
            }
            return message;
          });
        });
      }
    },
    [channelId, setMessages, shouldProcess]
  );

  /**
   * Handle thread reply notifications by updating reply count on root message
   */
  const handleThreadReply = useCallback(
    (data: NotificationData) => {
      if (
        (data.type === "own_thread_reply" || data.type === "thread_reply") &&
        data.channel_id === channelId &&
        data.root_message_id &&
        data.replies_count !== undefined &&
        (!shouldProcess || shouldProcess(data))
      ) {
        setMessages((prev) => {
          return prev.map((message) => {
            if (message.id === data.root_message_id) {
              return {
                ...message,
                reply_count: data.replies_count as number,
                ...(typeof data.timestamp === "string" && {
                  last_reply_at: data.timestamp,
                }),
                ...(Array.isArray(data.repliers) && {
                  repliers: data.repliers,
                }),
              };
            }
            return message;
          });
        });
      }
    },
    [channelId, setMessages, shouldProcess]
  );

  /**
   * Handle thread unread counts notifications by updating unread badge on root message
   */
  const handleThreadUnreadCounts = useCallback(
    (data: NotificationData) => {
      if (
        data.type === "thread_unread_counts" &&
        data.channel_id === channelId &&
        data.root_message_id !== undefined &&
        data.unread_count !== undefined &&
        (!shouldProcess || shouldProcess(data))
      ) {
        setMessages((prev) => {
          return prev.map((message) => {
            if (message.id === data.root_message_id) {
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
      }
    },
    [channelId, setMessages, shouldProcess]
  );

  /**
   * Combined handler that processes all notification types
   */
  const handleNotification = useCallback(
    (data: NotificationData) => {
      handleMessageEdit(data);
      handleMessageDelete(data);
      handleReactionUpdate(data);
      handleLinkPreview(data);
      handleThreadReply(data);
      handleThreadUnreadCounts(data);
    },
    [
      handleMessageEdit,
      handleMessageDelete,
      handleReactionUpdate,
      handleLinkPreview,
      handleThreadReply,
      handleThreadUnreadCounts,
    ]
  );

  return {
    handleMessageEdit,
    handleMessageDelete,
    handleReactionUpdate,
    handleLinkPreview,
    handleThreadReply,
    handleThreadUnreadCounts,
    handleNotification,
  };
};
