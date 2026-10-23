import React, { useRef, useState } from "react";
import { BarChart3 } from "lucide-react";
import { TrixEditor } from "../editor";
import { getCSRFToken } from "../../lib/utils/csrf";
import { useMessageSubmission } from "../../lib/hooks/useMessageSubmission";
import { draftKey, useDraft } from "../../lib/hooks/useDraft";
import { useTypingIndicator } from "../../lib/hooks/useTypingIndicator";
import { TypingIndicator } from "./TypingIndicator";
import { CreatePollDialog } from "../dialogs/CreatePollDialog";

interface MessageFormProps {
  channelId: number;
  organizationId: number;
  channelArchived?: boolean;
  onMessageSent?: () => void;
}

export const MessageForm: React.FC<MessageFormProps> = ({
  channelId,
  organizationId,
  channelArchived = false,
  onMessageSent,
}) => {
  const formRef = useRef<HTMLFormElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [pollDialogOpen, setPollDialogOpen] = useState(false);

  const { clearDraft } = useDraft(
    channelArchived ? null : draftKey(organizationId, "channel", channelId),
    formRef
  );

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

      const response = await fetch(`/api/v1/channels/${channelId}/messages`, {
        method: "POST",
        body: formData,
        credentials: "same-origin",
        headers: {
          "X-CSRF-Token": getCSRFToken(),
          Accept: "application/json",
          "X-Requested-With": "XMLHttpRequest",
        },
      });

      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }

      const data = await response.json();
      return {
        success: data.success || false,
        redirect_url: data.redirect_url,
      };
    },
    onSuccess: () => {
      clearDraft();
      onMessageSent?.();
    },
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
            className="shrink-0 mb-2 ml-2 p-2 rounded-md text-gray-500 hover:text-parletto-plum hover:bg-gray-100 cursor-pointer"
            aria-label="Create poll"
            title="Create poll"
          >
            <BarChart3 className="w-5 h-5" />
          </button>
        )}
        <div className="flex-1">
          <TrixEditor
            inputId={`message_content_${channelId}`}
            inputName="message[content]"
            placeholder="Type a message…"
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
