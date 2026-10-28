import React, { useRef, useState } from "react";
import { BarChart3 } from "lucide-react";
import { TrixEditor } from "../editor";
import api from "../../lib/api";
import { reportChannelNotFound } from "../../lib/utils/channelAccess";
import { useMessageSubmission } from "../../lib/hooks/useMessageSubmission";
import { draftKey, useDraft } from "../../lib/hooks/useDraft";
import { useTypingIndicator } from "../../lib/hooks/useTypingIndicator";
import { useEditLastOnArrowUp } from "../../lib/hooks/useEditLastOnArrowUp";
import { TypingIndicator } from "./TypingIndicator";
import { CreatePollDialog } from "../dialogs/CreatePollDialog";

interface MessageFormProps {
  channelId: number;
  organizationId: number;
  channelArchived?: boolean;
  /** Accessible name for the editor, e.g. "Message #General". */
  ariaLabel?: string;
  onMessageSent?: () => void;
  /** ArrowUp in the empty composer: edit your last message, true if one opened */
  onEditLast?: () => boolean;
}

export const MessageForm: React.FC<MessageFormProps> = ({
  channelId,
  organizationId,
  channelArchived = false,
  ariaLabel = "Message",
  onMessageSent,
  onEditLast,
}) => {
  const formRef = useRef<HTMLFormElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [pollDialogOpen, setPollDialogOpen] = useState(false);

  const { clearDraft } = useDraft(
    channelArchived ? null : draftKey(organizationId, "channel", channelId),
    formRef
  );

  useEditLastOnArrowUp(formRef, channelArchived ? undefined : onEditLast);

  const typingUsers = useTypingIndicator({
    channelId,
    containerRef: formRef,
    enabled: !channelArchived,
  });

  const { submitForm } = useMessageSubmission({
    formRef,
    enabled: !channelArchived,
    onSubmit: async (content: string) => {
      const formData = new FormData();
      formData.append("message[content]", content);

      // api throws an ApiError carrying the status, so a 404 (no longer a
      // member) can be told apart from other failures
      const data = await api.post<{ success?: boolean; redirect_url?: string }>(
        `/api/v1/channels/${channelId}/messages`,
        formData
      );
      return {
        success: data.success || false,
        redirect_url: data.redirect_url,
      };
    },
    onSuccess: () => {
      clearDraft();
      onMessageSent?.();
    },
    onError: (error) => reportChannelNotFound(error, channelId),
  });

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    submitForm();
  };

  // Construct URLs
  const uploadUrl = `/organizations/${organizationId}/files`;
  const deleteUrl = `/organizations/${organizationId}/files/__BLOB_ID__`;
  const maxFileSize = 5 * 1024 * 1024; // 5MB in bytes
  const maxFileSizeMB = 5;

  return (
    <div
      ref={containerRef}
      className="relative bg-white border-t border-gray-200 shrink-0"
    >
      <TypingIndicator users={typingUsers} />
      <form
        ref={formRef}
        onSubmit={handleSubmit}
        className="flex gap-3 items-end transition-transform duration-150 ease-out"
      >
        {!channelArchived && (
          <button
            type="button"
            onClick={() => setPollDialogOpen(true)}
            className="shrink-0 mb-2 ml-2 p-3 md:p-2 rounded-md text-gray-500 hover:text-parletto-plum hover:bg-gray-100 cursor-pointer"
            aria-label="Create poll"
            title="Create poll"
          >
            <BarChart3 className="w-5 h-5" />
          </button>
        )}
        {/* min-w-0 so the composer can narrow with the channel column, e.g.
            next to the thread panel, instead of pushing it wider */}
        <div className="flex-1 min-w-0">
          <TrixEditor
            inputId={`message_content_${channelId}`}
            inputName="message[content]"
            placeholder="Type a message…"
            ariaLabel={ariaLabel}
            channelId={channelId}
            disabled={channelArchived}
            uploadUrl={uploadUrl}
            deleteUrl={deleteUrl}
            maxFileSizeBytes={maxFileSize}
            maxFileSizeMB={maxFileSizeMB}
            showSendButton
            onSubmit={submitForm}
            className="chat-trix-editor"
          />
        </div>
      </form>
      <CreatePollDialog
        channelId={channelId}
        isOpen={pollDialogOpen}
        onClose={() => setPollDialogOpen(false)}
        onCreated={onMessageSent}
      />
    </div>
  );
};
