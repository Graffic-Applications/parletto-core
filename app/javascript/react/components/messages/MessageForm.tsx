import React, { useCallback, useRef } from "react";
import { TrixEditor } from "../editor";
import { buildTrimmedSubmission } from "../../lib/utils/messageSubmission";
import { getCSRFToken } from "../../lib/utils/csrf";
import type { TrixEditorElement } from "../../lib/types/trix";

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

  const clearEditor = useCallback(() => {
    const editor = formRef.current?.querySelector(
      "trix-editor"
    ) as TrixEditorElement | null;
    if (editor?.editor) {
      editor.editor.loadHTML("");
    }
  }, []);

  const restoreEditor = useCallback((content: string) => {
    const editor = formRef.current?.querySelector(
      "trix-editor"
    ) as TrixEditorElement | null;
    if (editor?.editor) {
      editor.editor.loadHTML(content);
    }
  }, []);

  const submitForm = useCallback(async () => {
    if (channelArchived || !formRef.current) return;

    const form = formRef.current;
    const editor = form.querySelector(
      "trix-editor"
    ) as TrixEditorElement | null;
    if (!editor) return;

    // Build trimmed submission data
    const { formData, isBlank } = buildTrimmedSubmission({
      form,
      contentElement: editor,
    });

    if (isBlank) return;

    // Store content before clearing in case we need to restore on error
    const hiddenInput = form.querySelector(
      'input[name="message[content]"]'
    ) as HTMLInputElement | null;
    const storedContent = hiddenInput?.value || editor.innerHTML || "";

    // Clear the form immediately for better UX
    clearEditor();

    try {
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

      if (!data.success) {
        console.error("Failed to send message:", data.errors);
        restoreEditor(storedContent);
      } else {
        if (data.redirect_url) {
          window.location.href = data.redirect_url;
        } else {
          onMessageSent?.();
        }
      }
    } catch (error) {
      console.error("Error sending message:", error);
      restoreEditor(storedContent);
      alert("Failed to send message. Please try again.");
    }
  }, [channelId, channelArchived, clearEditor, restoreEditor, onMessageSent]);

  const handleSubmit = useCallback(
    (event: React.FormEvent) => {
      event.preventDefault();
      submitForm();
    },
    [submitForm]
  );

  // Construct URLs
  const uploadUrl = `/organizations/${organizationId}/files`;
  const deleteUrl = `/organizations/${organizationId}/files/__BLOB_ID__`;
  const maxFileSize = 5 * 1024 * 1024; // 5MB in bytes
  const maxFileSizeMB = 5;

  return (
    <div
      ref={containerRef}
      className="bg-white border-t border-gray-200 shrink-0"
    >
      <form
        ref={formRef}
        onSubmit={handleSubmit}
        className="flex gap-3 items-end transition-transform duration-150 ease-out"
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
            onSubmit={submitForm}
            className="chat-trix-editor"
          />
        </div>
      </form>
    </div>
  );
};
