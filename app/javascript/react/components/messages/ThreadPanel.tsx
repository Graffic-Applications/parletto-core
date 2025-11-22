import React, { useEffect, useRef, useState, useCallback } from "react";
import { Message } from "../../types";
import { messagesService } from "../../lib/services/messages";
import { Message as MessageComponent } from "./Message";
import { ImageDialog } from "../modals/ImageDialog";
import { MessageEditDialog } from "../modals/MessageEditDialog";
import { NotificationData } from "../../lib/hooks";
import { X, MessageSquareMore } from "lucide-react";
import { useMentionAutocomplete } from "../../lib/hooks/useMentionAutocomplete";
import { MentionAutocompleteDropdown } from "./MentionAutocompleteDropdown";
// @ts-ignore - JavaScript module
import { buildTrimmedSubmission } from "../../../utils/message_submission";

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
  const panelRef = useRef<HTMLDivElement>(null);
  const repliesContainerRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const editorContainerRef = useRef<HTMLDivElement>(null);
  const trixEditorRef = useRef<HTMLElement>(null);
  const [replies, setReplies] = useState<Message[]>(initialReplies);
  const [panelWidth, setPanelWidth] = useState(DEFAULT_WIDTH);
  const [isResizing, setIsResizing] = useState(false);
  const [selectedImageUrl, setSelectedImageUrl] = useState<string | null>(null);
  const [editingMessage, setEditingMessage] = useState<Message | null>(null);
  const rootMessageElementRef = useRef<HTMLElement | null>(null);

  // Mark thread as read when panel opens
  useEffect(() => {
    messagesService.markRead(channelId, rootMessage.id).catch(console.error);
  }, [channelId, rootMessage.id]);

  // Update URL when panel opens
  useEffect(() => {
    const desiredPath = `/channels/${channelId}/threads/${rootMessage.id}`;
    if (window.location.pathname !== desiredPath) {
      history.pushState({}, "", desiredPath);
    }

    return () => {
      // Reset URL when panel closes
      const channelPath = `/channels/${channelId}`;
      if (window.location.pathname !== channelPath) {
        history.pushState({}, "", channelPath);
      }
    };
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

  // Adjust main messages area margin when panel width changes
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

  // Handle WebSocket notifications for new replies via window global
  useEffect(() => {
    const handleNotification = (data: NotificationData) => {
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
      } else if (
        data.type === "reaction_update" &&
        data.channel_id === channelId &&
        data.message_id
      ) {
        // Update reactions for root message or any reply
        setReplies((prev) => {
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
    };

    // Store the handler so parent can call it
    (window as any).__threadPanelNotificationHandler = handleNotification;

    return () => {
      delete (window as any).__threadPanelNotificationHandler;
    };
  }, [channelId, rootMessage.id]);

  // Update panel width styles when panelWidth changes
  useEffect(() => {
    if (!panelRef.current) return;
    const panel = panelRef.current;
    panel.style.width = `${panelWidth}px`;
    panel.style.maxWidth = `${MAX_WIDTH}px`;
    panel.style.minWidth = `${MIN_WIDTH}px`;
    panel.style.overflowX = "hidden";
    panel.style.boxSizing = "border-box";
  }, [panelWidth]);

  // Initialize resizable panel (only once on mount)
  useEffect(() => {
    if (!panelRef.current) return;

    const panel = panelRef.current;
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
      setIsResizing(false);
      document.removeEventListener("mousemove", onMouseMove);
      document.removeEventListener("mouseup", onMouseUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };

    const onMouseDown = (e: MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setIsResizing(true);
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
  }, []); // Only run once on mount

  // Focus editor after mount
  useEffect(() => {
    const tryFocus = () => {
      const editorEl = editorContainerRef.current?.querySelector(
        "trix-editor"
      ) as any;
      if (editorEl && editorEl.editor) {
        requestAnimationFrame(() => {
          try {
            editorEl.focus();
            const doc = editorEl.editor.getDocument();
            editorEl.editor.setSelectedRange([
              doc.getLength(),
              doc.getLength(),
            ]);
          } catch (_) {
            // Ignore focus errors
          }
        });
      }
    };

    requestAnimationFrame(tryFocus);
    setTimeout(tryFocus, 50);
  }, []);

  // Setup editor shortcuts (Enter to submit, Shift+Enter for newline)
  useEffect(() => {
    const editorEl = editorContainerRef.current?.querySelector(
      "trix-editor"
    ) as any;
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
        const form = formRef.current;
        if (form) {
          form.dispatchEvent(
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

  // Ensure Stimulus controllers connect to React-rendered elements
  useEffect(() => {
    if (!editorContainerRef.current) return;

    const ensureControllersConnected = () => {
      const trixEditor =
        editorContainerRef.current?.querySelector("trix-editor");
      if (!trixEditor) return;

      const checkReady = () => {
        const toolbar = trixEditor.previousElementSibling;
        const isReady =
          (trixEditor as any).editor &&
          toolbar &&
          toolbar.tagName === "TRIX-TOOLBAR";

        if (!isReady) {
          setTimeout(checkReady, 50);
        }
      };

      if ((trixEditor as any).editor) {
        checkReady();
      } else {
        trixEditor.addEventListener(
          "trix-initialize",
          () => {
            setTimeout(checkReady, 100);
          },
          { once: true }
        );
      }
    };

    const timeoutId = setTimeout(ensureControllersConnected, 100);
    return () => clearTimeout(timeoutId);
  }, []);

  const scrollToBottom = () => {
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
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const form = e.currentTarget as HTMLFormElement;
    const editor = form.querySelector("trix-editor") as any;

    if (!editor || !editor.editor) return;

    // Trix automatically syncs to the hidden input, but buildTrimmedSubmission
    // will handle getting the content from either the hidden input or editor HTML
    const { content, formData, trimmedHtml, isBlank } = buildTrimmedSubmission({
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
        const apiError = error as any;
        if (apiError.errors) {
          const errorMessage = Array.isArray(apiError.errors)
            ? apiError.errors.join(", ")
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
  const membersUrl = `/channels/${channelId}/members`;
  const formAction = `/api/v1/channels/${channelId}/messages/${rootMessage.id}/replies`;
  const maxFileSize = 5 * 1024 * 1024; // 5MB
  const maxFileSizeMB = 5;

  // Setup mention autocomplete
  const mentionAutocomplete = useMentionAutocomplete({
    membersUrl,
    editorRef: trixEditorRef,
    enabled: true,
  });

  // Set trix editor ref when it's available
  useEffect(() => {
    if (editorContainerRef.current) {
      const trixEditor =
        editorContainerRef.current.querySelector("trix-editor");
      if (trixEditor) {
        trixEditorRef.current = trixEditor as HTMLElement;
      }
    }
  }, []);

  return (
    <div
      ref={panelRef}
      className="fixed inset-y-0 right-0 bg-white shadow-2xl border-l border-gray-200 flex flex-col z-50"
      style={{ width: `${panelWidth}px` }}
    >
      {/* Resizer handle */}
      <div
        data-thread-panel-resizer
        className="absolute left-0 top-0 h-full cursor-col-resize hover:bg-teal-200/30 z-10"
        style={{
          pointerEvents: "auto",
          width: "4px",
          marginLeft: "-2px",
          touchAction: "none",
        }}
      />

      {/* Header */}
      <div className="p-3 border-b border-gray-200 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2 text-teal-700 font-semibold text-sm">
          <MessageSquareMore className="w-4 h-4" />
          <span>Thread</span>
        </div>
        <button
          className="text-gray-500 hover:text-gray-700 cursor-pointer"
          onClick={onClose}
          type="button"
        >
          <X className="w-4.5 h-4.5" />
        </button>
      </div>

      {/* Replies container */}
      <div ref={repliesContainerRef} className="flex-1 overflow-y-auto">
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
              const messageToEdit = rootMessage.id === messageId 
                ? rootMessage 
                : replies.find((m) => m.id === messageId);
              if (messageToEdit) {
                setEditingMessage(messageToEdit);
              }
            }}
            onDelete={async (messageId) => {
              try {
                await messagesService.delete(channelId, messageId);
                // Update replies state - remove deleted message
                setReplies((prev) => prev.filter((m) => m.id !== messageId));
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
                await messagesService.delete(channelId, messageId);
                // Update replies state - remove deleted message
                setReplies((prev) => prev.filter((m) => m.id !== messageId));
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
          <div
            ref={editorContainerRef}
            className="relative"
            data-controller="trix-icons trix-file-upload"
            data-trix-file-upload-organization-id-value={String(organizationId)}
            data-trix-file-upload-upload-url-value={uploadUrl}
            data-trix-file-upload-delete-url-value={deleteUrl}
            data-trix-file-upload-max-file-size-value={String(maxFileSize)}
            data-trix-file-upload-max-file-size-m-b-value={String(
              maxFileSizeMB
            )}
          >
            <input
              type="hidden"
              name="message[content]"
              id={`thread_message_content_${rootMessage.id}`}
            />
            <trix-editor
              input={`thread_message_content_${rootMessage.id}`}
              placeholder="Reply in thread"
              className="chat-trix-editor"
              data-trix-icons-target="editor"
              data-trix-file-upload-target="editor"
            />

            {/* Mention autocomplete dropdown */}
            <MentionAutocompleteDropdown
              isOpen={mentionAutocomplete.isOpen}
              members={mentionAutocomplete.filteredMembers}
              selectedIndex={mentionAutocomplete.selectedIndex}
              position={mentionAutocomplete.position}
              onSelectMember={mentionAutocomplete.selectMember}
            />

            <template data-trix-icons-target="sendButtonTemplate">
              <button
                type="submit"
                className="bg-teal-600 hover:bg-teal-700 text-white font-medium py-2 px-4 rounded-md transition-colors flex items-center justify-center gap-2 shadow-sm hover:shadow-md cursor-pointer"
              >
                <svg
                  className="w-4 h-4"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth="2"
                    d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8"
                  />
                </svg>
                <span className="text-sm">Send</span>
              </button>
            </template>
          </div>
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
              setReplies((prev) => {
                return prev.map((message) => {
                  if (message.id === updatedMessage.id) {
                    return updatedMessage;
                  }
                  return message;
                });
              });
            }
            setEditingMessage(null);
          }}
        />
      )}
    </div>
  );
};
