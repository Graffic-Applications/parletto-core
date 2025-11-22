import React, { useEffect, useRef } from "react";
import { Dialog } from "./Dialog";
import { Message } from "../../types";
import { useMentionAutocomplete } from "../../lib/hooks/useMentionAutocomplete";
import { MentionAutocompleteDropdown } from "../messages/MentionAutocompleteDropdown";

// Declare Stimulus global type
declare global {
  interface Window {
    Stimulus?: {
      load?: (element?: Element) => void;
      start?: () => void;
    };
  }
}

interface MessageEditDialogProps {
  message: Message | null;
  channelId: number;
  organizationId: number;
  isOpen: boolean;
  onClose: () => void;
  onSave?: (message: Message) => void;
}

export const MessageEditDialog: React.FC<MessageEditDialogProps> = ({
  message,
  channelId,
  organizationId,
  isOpen,
  onClose,
  onSave,
}) => {
  const formRef = useRef<HTMLFormElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<HTMLInputElement>(null);
  const trixEditorRef = useRef<HTMLElement>(null);

  // Ensure Stimulus controllers connect to React-rendered elements
  useEffect(() => {
    if (!containerRef.current || !isOpen || !message) return;

    // Wait for Trix editor and toolbar to be ready
    const ensureControllersConnected = () => {
      const trixEditor = containerRef.current?.querySelector("trix-editor");
      if (!trixEditor) return;

      // Check if Trix is initialized and toolbar exists
      const checkReady = () => {
        const toolbar = trixEditor.previousElementSibling;
        const isReady =
          trixEditor.editor && toolbar && toolbar.tagName === "TRIX-TOOLBAR";

        if (isReady) {
          // Load the message content into Trix editor
          if (message.content) {
            try {
              // Use loadHTML to set the content
              (trixEditor as any).editor.loadHTML(message.content);
              // Focus and place caret at end
              setTimeout(() => {
                try {
                  trixEditor.focus();
                  const doc = (trixEditor as any).editor.getDocument();
                  (trixEditor as any).editor.setSelectedRange([
                    doc.getLength(),
                    doc.getLength(),
                  ]);
                } catch (_) {}
              }, 50);
            } catch (error) {
              console.error("Error loading content into Trix:", error);
            }
          }
        } else {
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

    // Start checking after React has rendered
    const timeoutId = setTimeout(ensureControllersConnected, 100);
    return () => clearTimeout(timeoutId);
  }, [isOpen, message]);

  // Handle form submission
  useEffect(() => {
    if (!formRef.current) return;

    const form = formRef.current;
    const handleSubmit = async (e: Event) => {
      e.preventDefault();
      e.stopPropagation();

      // Use the same trimming logic as message-form controller
      const { buildTrimmedSubmission } = await import(
        "../../../utils/message_submission"
      );
      const trixEditor = containerRef.current?.querySelector("trix-editor");
      const { content, formData, isBlank } = buildTrimmedSubmission({
        form,
        contentElement: trixEditor as HTMLElement,
      });

      if (isBlank || !content || !content.trim()) {
        alert("Message content cannot be empty");
        return;
      }

      try {
        // Import messagesService dynamically to avoid circular dependencies
        const { messagesService } = await import("../../lib/services/messages");
        const trimmedContent = formData.get("message[content]") as string;
        const response = await messagesService.update(channelId, message!.id, {
          content: trimmedContent,
        });

        if (response.success && response.message) {
          onSave?.(response.message);
          onClose();
        } else {
          alert("Failed to update message");
        }
      } catch (error) {
        console.error("Error updating message:", error);
        alert("Failed to update message. Please try again.");
      }
    };

    form.addEventListener("submit", handleSubmit);
    return () => form.removeEventListener("submit", handleSubmit);
  }, [channelId, message, onClose, onSave]);

  if (!message) return null;

  // Construct URLs
  const uploadUrl = `/organizations/${organizationId}/files`;
  const deleteUrl = `/organizations/${organizationId}/files/__BLOB_ID__`;
  const membersUrl = `/channels/${channelId}/members`;
  const formAction = `/api/v1/channels/${channelId}/messages/${message.id}`;
  const maxFileSize = 5 * 1024 * 1024; // 5MB in bytes
  const maxFileSizeMB = 5;

  // Setup mention autocomplete
  const mentionAutocomplete = useMentionAutocomplete({
    membersUrl,
    editorRef: trixEditorRef,
    enabled: isOpen,
  });

  // Set trix editor ref when it's available
  useEffect(() => {
    if (containerRef.current && isOpen) {
      const trixEditor = containerRef.current.querySelector("trix-editor");
      if (trixEditor) {
        trixEditorRef.current = trixEditor as HTMLElement;
      }
    }
  }, [isOpen]);

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      title="Edit Message"
      size="lg"
      className="max-w-2xl"
    >
      <div ref={containerRef}>
        <form
          ref={formRef}
          action={formAction}
          method="patch"
          data-local="false"
          data-turbo="false"
          className="flex flex-col gap-4"
        >
          <div
            className="relative border-gray-200 border rounded-sm overflow-hidden"
            data-controller="trix-icons trix-file-upload auto-resize"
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
              ref={editorRef}
              id={`message_content_edit_${message.id}`}
            />
            <trix-editor
              input={`message_content_edit_${message.id}`}
              placeholder="Edit your message…"
              className="chat-trix-editor"
              data-trix-icons-target="editor"
              data-trix-file-upload-target="editor"
              data-auto-resize-target="content"
            />

            {/* Mention autocomplete dropdown */}
            <MentionAutocompleteDropdown
              isOpen={mentionAutocomplete.isOpen}
              members={mentionAutocomplete.filteredMembers}
              selectedIndex={mentionAutocomplete.selectedIndex}
              position={mentionAutocomplete.position}
              onSelectMember={mentionAutocomplete.selectMember}
            />
          </div>

          <div className="flex gap-2 justify-end">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 text-sm text-gray-700 hover:text-gray-900 hover:bg-gray-100 rounded"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-3 py-1.5 text-sm bg-teal-600 text-white hover:bg-teal-700 rounded"
            >
              Save
            </button>
          </div>
        </form>
      </div>
    </Dialog>
  );
};
