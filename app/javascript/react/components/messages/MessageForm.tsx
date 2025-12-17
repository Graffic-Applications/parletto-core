import React, { useEffect, useRef } from "react";
import { TrixEditor } from "../editor";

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

  useEffect(() => {
    // Set up message sent callback after form submission
    if (formRef.current && onMessageSent) {
      const handleMessageSent = () => {
        // The message-form controller handles the submission
        // We can listen for custom events or use a MutationObserver
        // For now, we'll rely on the controller's success handling
        onMessageSent();
      };

      // Listen for form submission success
      const form = formRef.current;
      const observer = new MutationObserver(() => {
        // Check if form was cleared (indicates successful submission)
        const editor = form.querySelector("trix-editor");
        if (editor && editor.innerHTML.trim() === "") {
          handleMessageSent();
        }
      });

      if (form) {
        observer.observe(form, { childList: true, subtree: true });
        return () => observer.disconnect();
      }
    }
  }, [onMessageSent]);

  // Construct URLs
  const uploadUrl = `/organizations/${organizationId}/files`;
  const deleteUrl = `/organizations/${organizationId}/files/__BLOB_ID__`;
  const formAction = `/api/v1/channels/${channelId}/messages`;
  const maxFileSize = 5 * 1024 * 1024; // 5MB in bytes
  const maxFileSizeMB = 5;

  return (
    <div
      ref={containerRef}
      className="bg-white border-t border-gray-200 shrink-0"
    >
      <form
        ref={formRef}
        action={formAction}
        method="post"
        data-local="false"
        data-turbo="false"
        className="flex gap-3 items-end transition-transform duration-150 ease-out"
        data-controller="message-form"
        data-action="submit->message-form#submitForm"
        data-message-form-target="form"
      >
        <div className="flex-1">
          <TrixEditor
            inputId={`message_content_${channelId}`}
            inputName="message[content]"
            placeholder="Type a message…"
            organizationId={organizationId}
            channelId={channelId}
            disabled={channelArchived}
            uploadUrl={uploadUrl}
            deleteUrl={deleteUrl}
            maxFileSizeBytes={maxFileSize}
            maxFileSizeMB={maxFileSizeMB}
            showSendButton
            trixEditorDataAttributes={{
              "data-message-form-target": "content",
              "data-channel-archived": channelArchived ? "true" : "false",
            }}
            className="chat-trix-editor"
          />
        </div>
      </form>
    </div>
  );
};
