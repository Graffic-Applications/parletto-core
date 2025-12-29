import React, { useEffect, useRef } from "react";
import { Message } from "../../types";
import { Button } from "../ui";
import { TrixEditor } from "../editor";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../ui/dialog";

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
  const containerRef = useRef<HTMLDivElement | null>(null);

  // Handle form submission
  useEffect(() => {
    if (!formRef.current) return;

    const form = formRef.current;
    const handleSubmit = async (e: Event) => {
      e.preventDefault();
      e.stopPropagation();

      // Use the same trimming logic as MessageForm
      const { buildTrimmedSubmission } = await import(
        "../../lib/utils/messageSubmission"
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
  const membersUrl = `/api/v1/channels/${channelId}/members`;
  const formAction = `/api/v1/channels/${channelId}/messages/${message.id}`;
  const maxFileSize = 5 * 1024 * 1024; // 5MB in bytes
  const maxFileSizeMB = 5;

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Edit Message</DialogTitle>
        </DialogHeader>
        <div ref={containerRef}>
          <form
            ref={formRef}
            action={formAction}
            method="patch"
            data-local="false"
            data-turbo="false"
            className="flex flex-col gap-4"
          >
            <TrixEditor
              inputId={`message_content_edit_${message.id}`}
              inputName="message[content]"
              placeholder="Edit your message…"
              initialContent={message.content}
              channelId={channelId}
              uploadUrl={uploadUrl}
              deleteUrl={deleteUrl}
              maxFileSizeBytes={maxFileSize}
              maxFileSizeMB={maxFileSizeMB}
              mentionMembersUrl={membersUrl}
              showSendButton={false}
              className="chat-trix-editor"
            />

            <div className="flex gap-2 justify-end">
              <Button type="button" onClick={onClose} variant="ghost" size="sm">
                Cancel
              </Button>
              <Button type="submit" size="sm">
                Save
              </Button>
            </div>
          </form>
        </div>
      </DialogContent>
    </Dialog>
  );
};
