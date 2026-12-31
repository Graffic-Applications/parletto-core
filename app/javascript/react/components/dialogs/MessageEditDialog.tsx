import React, { useRef } from "react";
import { Message } from "../../types";
import { Button } from "../ui";
import { TrixEditor } from "../editor";
import {
  markSending,
  unmarkSending,
} from "../../lib/utils/trixAttachmentDelete";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../ui/dialog";
import {
  buildTrimmedSubmission,
  PENDING_UPLOAD_MESSAGE,
  waitForEditorSync,
} from "@/lib/utils/messageSubmission";
import { messagesService } from "@/lib/services/messages";
import {
  dismissUnresolvedMentions,
  showUnresolvedMentions,
} from "@/lib/unresolvedMentions";
import { handleApiError } from "../../lib/utils/errorHandling";
import { reportChannelNotFound } from "../../lib/utils/channelAccess";
import { toast } from "sonner";
import { useBroadcastConfirm } from "../../lib/hooks/useBroadcastConfirm";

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
  const containerRef = useRef<HTMLDivElement | null>(null);
  // "Notify N people?" when the edit adds @channel or @here in a big channel
  const broadcast = useBroadcastConfirm(channelId);

  // Handled via React's onSubmit rather than an effect-attached listener:
  // DialogContent renders in a portal that is not mounted yet when effects
  // first run, so formRef would be null and the form would submit natively.
  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    e.stopPropagation();

    const form = e.currentTarget;
    // The last keystrokes reach Trix's hidden input on the next frame
    await waitForEditorSync();
    const trixEditor = containerRef.current?.querySelector("trix-editor");
    const { content, formData, isBlank, hasPendingUploads } =
      buildTrimmedSubmission({
        form,
        contentElement: trixEditor as HTMLElement,
      });

    if (hasPendingUploads) {
      toast.info(PENDING_UPLOAD_MESSAGE, { id: "pending-upload" });
      return;
    }

    if (isBlank || !content || !content.trim()) {
      toast.error("Message content cannot be empty");
      return;
    }

    const trimmedContent = formData.get("message[content]") as string;
    if (!(await broadcast.confirm(trimmedContent, message!.content))) return;

    // Closing the dialog while saving mustn't delete the uploads being saved.
    // Once saved, the dialog closes with its content sent, so the mark stays.
    markSending(trixEditor);
    dismissUnresolvedMentions();
    try {
      const response = await messagesService.update(channelId, message!.id, {
        content: trimmedContent,
      });

      if (response.success && response.message) {
        onSave?.(response.message);
        showUnresolvedMentions(
          response.message.id,
          response.unresolved_mentions
        );
        onClose();
      } else {
        unmarkSending(trixEditor);
        toast.error("Failed to update message");
      }
    } catch (error) {
      unmarkSending(trixEditor);
      if (reportChannelNotFound(error, channelId)) {
        onClose();
        return;
      }
      console.error("Error updating message:", error);
      handleApiError(error, "Failed to update message. Please try again.");
    }
  };

  if (!message) return null;

  // Construct URLs
  const uploadUrl = `/organizations/${organizationId}/files`;
  const deleteUrl = `/organizations/${organizationId}/files/__BLOB_ID__`;
  // With the people and bots a mention adds
  const membersUrl = `/api/v1/channels/${channelId}/members?include_addable=true`;
  const formAction = `/api/v1/channels/${channelId}/messages/${message.id}`;

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent
        className="max-w-2xl"
        // The editor focuses itself with the caret after the loaded text
        // (autoFocus); Radix's own focus would land before the text loads
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>Edit Message</DialogTitle>
        </DialogHeader>
        <div ref={containerRef}>
          <form
            action={formAction}
            method="patch"
            className="flex flex-col gap-4"
            onSubmit={handleSubmit}
          >
            <TrixEditor
              inputId={`message_content_edit_${message.id}`}
              inputName="message[content]"
              placeholder="Edit your message…"
              ariaLabel="Edit message"
              initialContent={message.content}
              // Focused with the caret after the text, ready to type
              autoFocus
              channelId={channelId}
              uploadUrl={uploadUrl}
              deleteUrl={deleteUrl}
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
      {broadcast.dialog}
    </Dialog>
  );
};
