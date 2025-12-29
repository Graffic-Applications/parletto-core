import React, { useEffect, useRef, useState, useCallback } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Message } from "../../types";
import { messagesService } from "../../lib/services/messages";
import { Message as MessageComponent } from "./Message";
import { ImageDialog } from "../dialogs/ImageDialog";
import { MessageEditDialog } from "../dialogs/MessageEditDialog";
import {
  useNotificationSubscription,
  NotificationData,
} from "../../contexts/NotificationsContext";
import { X, MessageSquareMore, ArrowLeft } from "lucide-react";
import { useMessages, useNotificationHandlers } from "../../lib/hooks";
import { TrixEditor } from "../editor";
import { buildTrimmedSubmission } from "../../lib/utils/messageSubmission";
import type { TrixEditorElement } from "../../lib/types/trix";

const DEFAULT_WIDTH = 480;
const MAX_WIDTH = 1124;
const MIN_WIDTH = 320;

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
  const [panelWidth, setPanelWidth] = useState(DEFAULT_WIDTH);
  const [selectedImageUrl, setSelectedImageUrl] = useState<string | null>(null);
  const rootMessageElementRef = useRef<HTMLElement | null>(null);
  const isMobile = window.innerWidth < 768;

  // Handle back navigation
  const handleBack = useCallback(() => {
    const channelPath = urlOrganizationId
      ? `/organizations/${urlOrganizationId}/channels/${channelId}`
      : `/channels/${channelId}`;
    navigate(channelPath);
    onClose();
  }, [navigate, channelId, urlOrganizationId, onClose]);

  const scrollToBottom = useCallback(() => {
    if (repliesContainerRef.current) {
      requestAnimationFrame(() => {
        if (repliesContainerRef.current) {
          repliesContainerRef.current.scrollTop =
            repliesContainerRef.current.scrollHeight;
          requestAnimationFrame(() => {
            if (repliesContainerRef.current) {
              repliesContainerRef.current.scrollTop =
                repliesContainerRef.current.scrollHeight;
            }
          });
        }
      });
    }
  }, []);

  // Mark thread as read when panel opens
  useEffect(() => {
    messagesService.markRead(channelId, rootMessage.id).catch(console.error);
  }, [channelId, rootMessage.id]);

  // Update URL when panel opens
  useEffect(() => {
    const desiredPath = urlOrganizationId
      ? `/organizations/${urlOrganizationId}/channels/${channelId}/threads/${rootMessage.id}`
      : `/channels/${channelId}/threads/${rootMessage.id}`;
    if (window.location.pathname !== desiredPath) {
      history.pushState({}, "", desiredPath);
    }

    return () => {
      // Reset URL when panel closes
      const channelPath = urlOrganizationId
        ? `/organizations/${urlOrganizationId}/channels/${channelId}`
        : `/channels/${channelId}`;
      if (window.location.pathname !== channelPath) {
        history.pushState({}, "", channelPath);
      }
    };
  }, [channelId, rootMessage.id, urlOrganizationId]);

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

  // Adjust main messages area margin when panel width changes (desktop only)
  useEffect(() => {
    const messages = document.getElementById("messages");
    if (messages) {
      messages.style.marginRight = `${panelWidth}px`;
      messages.style.transition = "margin-right 0.2s ease-out";
    }

    return () => {
      const messages = document.getElementById("messages");
      if (messages) {
        messages.style.marginRight = "";
        messages.style.transition = "";
      }
    };
  }, [panelWidth]);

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
        // Scroll to bottom after a short delay to ensure DOM is updated
        setTimeout(() => {
          scrollToBottom();
        }, 100);
      }
    },
    [
      channelId,
      rootMessage.id,
      scrollToBottom,
      handleReactionUpdate,
      setReplies,
    ]
  );

  // Subscribe to notifications via context
  useNotificationSubscription(handleNotification);

  // Update panel width styles when panelWidth changes (desktop only)
  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    panel.style.width = `${panelWidth}px`;
    panel.style.maxWidth = `${MAX_WIDTH}px`;
    panel.style.minWidth = `${MIN_WIDTH}px`;
    panel.style.overflowX = "hidden";
    panel.style.boxSizing = "border-box";
  }, [panelWidth]);

  // Initialize resizable panel (only once on mount, desktop only)
  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    const handle = panel.querySelector(
      "[data-thread-panel-resizer]"
    ) as HTMLElement;
    if (!handle) return;

    handle.style.pointerEvents = "auto";
    handle.style.userSelect = "none";

    let startX = 0;
    let startWidth = panelWidth;

    const onMouseMove = (e: MouseEvent) => {
      e.preventDefault();
      const delta = startX - e.clientX;
      const newWidth = Math.max(
        MIN_WIDTH,
        Math.min(MAX_WIDTH, startWidth + delta)
      );
      setPanelWidth(newWidth);
    };

    const onMouseUp = () => {
      document.removeEventListener("mousemove", onMouseMove);
      document.removeEventListener("mouseup", onMouseUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };

    const onMouseDown = (e: MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      startX = e.clientX;
      // Get current width from the panel element to ensure we have the latest value
      startWidth = panelRef.current ? panelRef.current.offsetWidth : panelWidth;
      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";
      document.addEventListener("mousemove", onMouseMove);
      document.addEventListener("mouseup", onMouseUp);
    };

    handle.addEventListener("mousedown", onMouseDown);

    return () => {
      handle.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("mousemove", onMouseMove);
      document.removeEventListener("mouseup", onMouseUp);
      // Reset cursor and user select on cleanup
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
  }, []); // Only run once on mount, skip on mobile

  // Setup editor shortcuts (Enter to submit) for the reply editor
  useEffect(() => {
    const form = formRef.current;
    if (!form) return;

    const editorEl = form.querySelector("trix-editor") as HTMLElement | null;
    if (!editorEl) return;

    const onKeyDown = (e: KeyboardEvent) => {
      // Submit on Enter (without Shift)
      if (e.key === "Enter" && !e.shiftKey) {
        // Don't submit if mention autocomplete dropdown is open
        const mentionDropdown = document.querySelector(
          '[data-mention-autocomplete-target="dropdown"]'
        );
        const isAutocompleteActive = editorEl.hasAttribute(
          "data-autocomplete-active"
        );
        if (
          (mentionDropdown && !mentionDropdown.classList.contains("hidden")) ||
          isAutocompleteActive
        ) {
          return; // Let mention autocomplete handle the Enter key
        }

        e.preventDefault();
        const formEl = formRef.current;
        if (formEl) {
          formEl.dispatchEvent(
            new Event("submit", { bubbles: true, cancelable: true })
          );
        }
      }
    };

    editorEl.addEventListener("keydown", onKeyDown);
    return () => {
      editorEl.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const form = e.currentTarget as HTMLFormElement;
    const editor = form.querySelector(
      "trix-editor"
    ) as TrixEditorElement | null;

    if (!editor || !editor.editor) return;

    // Trix automatically syncs to the hidden input, but buildTrimmedSubmission
    // will handle getting the content from either the hidden input or editor HTML
    const { trimmedHtml, isBlank } = buildTrimmedSubmission({
      form,
      contentElement: editor,
    });

    if (isBlank) {
      return;
    }

    // Double-check that we have content
    if (!trimmedHtml || trimmedHtml.trim() === "") {
      console.warn("Content is empty after trimming");
      return;
    }

    try {
      // Use trimmedHtml directly from buildTrimmedSubmission
      const response = await messagesService.replies(
        channelId,
        rootMessage.id,
        {
          content: trimmedHtml,
        }
      );

      if (response.success && response.message) {
        // Clear editor
        editor.editor.loadHTML("");
        const hiddenInput = form.querySelector(
          'input[name="message[content]"]'
        ) as HTMLInputElement;
        if (hiddenInput) {
          hiddenInput.value = "";
        }

        // Add reply to list
        setReplies((prev) => {
          // Check if message already exists (might have been added via WebSocket)
          const exists = prev.some((m) => m.id === response.message!.id);
          if (exists) {
            return prev;
          }
          return [...prev, response.message!];
        });

        scrollToBottom();
        onReplyAdded?.(response.message);
      }
    } catch (error) {
      console.error("Failed to submit reply:", error);
      // Handle ApiError from api.ts
      if (error && typeof error === "object" && "errors" in error) {
        const apiError = error as { errors?: unknown };
        if (apiError.errors) {
          const errorMessage = Array.isArray(apiError.errors)
            ? (apiError.errors as string[]).join(", ")
            : String(apiError.errors);
          alert(errorMessage || "Reply could not be created.");
        } else {
          alert("Reply could not be created.");
        }
      } else if (error instanceof Error) {
        alert(error.message || "Reply could not be created.");
      } else {
        alert("Reply could not be created.");
      }
    }
  };

  const uploadUrl = `/organizations/${organizationId}/files`;
  const deleteUrl = `/organizations/${organizationId}/files/__BLOB_ID__`;
  const formAction = `/api/v1/channels/${channelId}/messages/${rootMessage.id}/replies`;
  const maxFileSize = 5 * 1024 * 1024; // 5MB
  const maxFileSizeMB = 5;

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

      {/* Header */}
      <div className="p-3 border-b border-gray-200 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2">
          {/* Back arrow - mobile only */}
          <button
            onClick={handleBack}
            className="inline-flex md:hidden items-center justify-center rounded p-1.5 text-gray-500 hover:text-teal-700 hover:bg-gray-50 cursor-pointer transition-colors -ml-1 mr-1"
            aria-label="Back to channel"
            type="button"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="flex items-center gap-2 text-teal-700 font-semibold text-sm">
            <MessageSquareMore className="w-4 h-4" />
            <span>Thread</span>
          </div>
        </div>
        {/* Close button - desktop only */}
        <button
          className="hidden md:inline-flex text-gray-500 hover:text-gray-700 cursor-pointer"
          onClick={onClose}
          type="button"
        >
          <X className="w-4.5 h-4.5" />
        </button>
      </div>

      {/* Replies container */}
      <div
        ref={repliesContainerRef}
        className="flex-1 overflow-y-auto"
        style={{
          WebkitOverflowScrolling: "touch",
          minHeight: 0,
        }}
      >
        <div className="border-b border-gray-100">
          <MessageComponent
            message={rootMessage}
            currentUserId={currentUserId}
            currentUserPhotoUrl={currentUserPhotoUrl}
            organizationId={organizationId}
            isHighlighted={false}
            inThreadPanel={true}
            onImageClick={(imageUrl) => setSelectedImageUrl(imageUrl)}
            onEdit={(messageId) => {
              const messageToEdit =
                rootMessage.id === messageId
                  ? rootMessage
                  : replies.find((m) => m.id === messageId);
              if (messageToEdit) {
                setEditingMessage(messageToEdit);
              }
            }}
            onDelete={async (messageId) => {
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
            }}
          />
        </div>
        {replies.map((reply) => (
          <MessageComponent
            key={reply.id}
            message={reply}
            currentUserId={currentUserId}
            currentUserPhotoUrl={currentUserPhotoUrl}
            organizationId={organizationId}
            inThreadPanel={true}
            onImageClick={(imageUrl) => setSelectedImageUrl(imageUrl)}
            onEdit={(messageId) => {
              const messageToEdit = replies.find((m) => m.id === messageId);
              if (messageToEdit) {
                setEditingMessage(messageToEdit);
              }
            }}
            onDelete={async (messageId) => {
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
            }}
          />
        ))}
      </div>

      {/* Reply form */}
      <div className="border-t border-gray-200 p-0 shrink-0">
        <form
          ref={formRef}
          action={formAction}
          method="post"
          data-local="false"
          data-turbo="false"
          onSubmit={handleSubmit}
        >
          <TrixEditor
            inputId={`thread_message_content_${rootMessage.id}`}
            inputName="message[content]"
            placeholder="Reply in thread"
            channelId={channelId}
            uploadUrl={uploadUrl}
            deleteUrl={deleteUrl}
            maxFileSizeBytes={maxFileSize}
            maxFileSizeMB={maxFileSizeMB}
            showSendButton
            autoFocus
            className="chat-trix-editor"
          />
        </form>
      </div>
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
