import React, { useEffect, useRef, useState, useCallback } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Message } from "../../../types";
import { messagesService } from "../../../lib/services/messages";
import { ImageDialog } from "../../dialogs/ImageDialog";
import { MessageEditDialog } from "../../dialogs/MessageEditDialog";
import {
  useNotificationSubscription,
  NotificationData,
} from "../../../contexts/NotificationsContext";
import { useMessages, useNotificationHandlers } from "../../../lib/hooks";
import { useThreadPanelResize } from "../../../lib/hooks/useThreadPanelResize";
import { useThreadPanelUrl } from "../../../lib/hooks/useThreadPanelUrl";
import { ThreadPanelHeader } from "./ThreadPanelHeader";
import { ThreadRepliesList } from "./ThreadRepliesList";
import { ThreadReplyForm } from "./ThreadReplyForm";

interface ThreadPanelProps {
  channelId: number;
  rootMessage: Message;
  replies: Message[];
  currentUserId?: number;
  currentUserPhotoUrl?: string;
  organizationId: number;
  onClose: () => void;
  onReplyAdded?: (message: Message) => void;
}

export const ThreadPanel: React.FC<ThreadPanelProps> = ({
  channelId,
  rootMessage,
  replies: initialReplies,
  currentUserId,
  currentUserPhotoUrl,
  organizationId,
  onClose,
  onReplyAdded,
}) => {
  const navigate = useNavigate();
  const { organizationId: urlOrganizationId } = useParams<{
    organizationId?: string;
  }>();
  const panelRef = useRef<HTMLDivElement>(null);
  const repliesContainerRef = useRef<HTMLDivElement>(null);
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
  const [selectedImageUrl, setSelectedImageUrl] = useState<string | null>(null);
  const rootMessageElementRef = useRef<HTMLElement | null>(null);
  const isMobile = window.innerWidth < 768;

  const { panelWidth } = useThreadPanelResize({ panelRef, isMobile });
  useThreadPanelUrl({ channelId, rootMessageId: rootMessage.id });

  // Handle back navigation
  const handleBack = useCallback(() => {
    const channelPath = urlOrganizationId
      ? `/organizations/${urlOrganizationId}/channels/${channelId}`
      : `/channels/${channelId}`;
    navigate(channelPath);
    onClose();
  }, [navigate, channelId, urlOrganizationId, onClose]);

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

  // Ensure margin is reset when component unmounts (panel closes)
  useEffect(() => {
    return () => {
      const messages = document.getElementById("messages");
      if (messages) {
        messages.style.marginRight = "";
        messages.style.transition = "";
      }
    };
  }, []);

  // Use shared notification handler for reaction updates
  const { handleReactionUpdate } = useNotificationHandlers({
    channelId,
    setMessages: setReplies,
  });

  // Handle WebSocket notifications for thread replies via context subscription
  const handleNotification = useCallback(
    (data: NotificationData) => {
      // Handle reaction updates (for replies and root message)
      handleReactionUpdate(data);

      // Handle new thread replies (specific to ThreadPanel)
      if (
        data.type === "new_message" &&
        data.channel_id === channelId &&
        data.message &&
        data.message.thread_root_id === rootMessage.id
      ) {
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
      setReplies,
    ]
  );

  // Subscribe to notifications via context
  useNotificationSubscription(handleNotification);

  const handleEdit = useCallback(
    (messageId: number) => {
      const messageToEdit =
        rootMessage.id === messageId
          ? rootMessage
          : replies.find((m) => m.id === messageId);
      if (messageToEdit) {
        setEditingMessage(messageToEdit);
      }
    },
    [rootMessage, replies, setEditingMessage]
  );

  const handleDelete = useCallback(
    async (messageId: number) => {
      try {
        // Only delete if it's a reply, not the root message
        if (messageId !== rootMessage.id) {
          await deleteReply(messageId);
        } else {
          // For root message, use messagesService directly
          await messagesService.delete(channelId, messageId);
        }
      } catch (error) {
        console.error("Failed to delete message:", error);
      }
    },
    [channelId, rootMessage.id, deleteReply]
  );

  return (
    <div
      ref={panelRef}
      className={
        "fixed inset-0 left-0 w-full h-full md:inset-y-0 md:right-0 md:left-auto md:w-auto bg-white shadow-2xl border-l border-gray-200 flex flex-col z-50 overflow-hidden"
      }
      style={isMobile ? {} : { width: `${panelWidth}px` }}
    >
      <div
        data-thread-panel-resizer
        className="hidden md:block absolute left-0 top-0 h-full cursor-col-resize hover:bg-teal-200/30 z-10"
        style={{
          pointerEvents: "auto",
          width: "4px",
          marginLeft: "-2px",
          touchAction: "none",
        }}
      />

      <ThreadPanelHeader
        onClose={onClose}
        onBack={handleBack}
        isMobile={isMobile}
      />

      <ThreadRepliesList
        rootMessage={rootMessage}
        replies={replies}
        channelId={channelId}
        currentUserId={currentUserId}
        currentUserPhotoUrl={currentUserPhotoUrl}
        organizationId={organizationId}
        repliesContainerRef={repliesContainerRef}
        onImageClick={(imageUrl) => setSelectedImageUrl(imageUrl)}
        onEdit={handleEdit}
        onDelete={handleDelete}
        deleteReply={deleteReply}
      />

      <ThreadReplyForm
        channelId={channelId}
        rootMessageId={rootMessage.id}
        organizationId={organizationId}
        formRef={formRef}
        repliesContainerRef={repliesContainerRef}
        onReplyAdded={onReplyAdded || (() => {})}
        setReplies={setReplies}
      />

      <ImageDialog
        imageUrl={selectedImageUrl}
        onClose={() => setSelectedImageUrl(null)}
      />
      {editingMessage && (
        <MessageEditDialog
          message={editingMessage}
          channelId={channelId}
          organizationId={organizationId}
          isOpen={!!editingMessage}
          onClose={() => setEditingMessage(null)}
          onSave={(updatedMessage) => {
            // Update the message in replies if it's a reply, otherwise it's the root message
            if (updatedMessage.thread_root_id === rootMessage.id) {
              updateMessage(updatedMessage.id, updatedMessage);
            }
            setEditingMessage(null);
          }}
        />
      )}
    </div>
  );
};

