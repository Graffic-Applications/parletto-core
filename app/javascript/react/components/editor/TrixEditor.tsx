import React, { useRef } from "react";
import {
  useMentionAutocomplete,
  useTrixAutoResize,
  useTrixEditor,
  useTrixFileUpload,
  useTrixShortcuts,
  useTrixToolbar,
} from "../../lib/hooks";
import type { TrixEditorElement } from "../../lib/types/trix";
import { MentionAutocompleteDropdown } from "../messages/MentionAutocompleteDropdown";
import { UploadProgress } from "./UploadProgress";

interface TrixEditorProps {
  inputId: string;
  inputName: string;
  placeholder?: string;
  initialContent?: string;
  autoFocus?: boolean;
  organizationId: number;
  channelId?: number;
  disabled?: boolean;
  /**
   * URL used for file uploads (same as trix_file_upload_controller uploadUrl).
   */
  uploadUrl: string;
  /**
   * URL template used for deleting attachments, with __BLOB_ID__ placeholder.
   */
  deleteUrl: string;
  maxFileSizeBytes?: number;
  maxFileSizeMB?: number;
  /**
   * Optional URL for mention autocomplete member lookup.
   */
  mentionMembersUrl?: string;
  /**
   * If true, injects the send button template into the toolbar.
   */
  showSendButton?: boolean;
  /**
   * Optional data attributes for the underlying trix-editor element.
   * This is useful for interop with existing Stimulus controllers
   * (e.g. message-form content targets).
   */
  trixEditorDataAttributes?: Record<string, string>;
  className?: string;
  /**
   * Callback when Enter key is pressed (without Shift) to submit the form.
   */
  onSubmit?: () => void;
}

export const TrixEditor: React.FC<TrixEditorProps> = ({
  inputId,
  inputName,
  placeholder,
  initialContent,
  autoFocus,
  organizationId,
  channelId,
  disabled = false,
  uploadUrl,
  deleteUrl,
  maxFileSizeBytes = 5 * 1024 * 1024,
  maxFileSizeMB = 5,
  mentionMembersUrl,
  showSendButton = true,
  trixEditorDataAttributes,
  className,
  onSubmit,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);

  const { editorRef, getEditor, loadContent } = useTrixEditor({
    containerRef,
    enabled: !disabled,
    initialContent,
    autoFocus,
  });

  // Ensure trix-editor loads initial content when provided
  React.useEffect(() => {
    if (initialContent) {
      loadContent(initialContent);
    }
  }, [initialContent, loadContent]);

  // Toolbar customisation and send button injection
  useTrixToolbar({
    editorRef: editorRef as React.RefObject<TrixEditorElement | null>,
    sendButtonTemplateSelector: showSendButton
      ? "[data-trix-send-button-template]"
      : "", // no-op if not showing
  });

  // File uploads
  const uploadState = useTrixFileUpload({
    editorRef: editorRef as React.RefObject<TrixEditorElement | null>,
    uploadUrl,
    deleteUrl,
    maxFileSize: maxFileSizeBytes,
    maxFileSizeMB,
  });

  // Auto-resize
  useTrixAutoResize({
    editorRef: editorRef as React.RefObject<TrixEditorElement | null>,
  });

  // Mention autocomplete
  const mentionAutocomplete = useMentionAutocomplete({
    membersUrl:
      mentionMembersUrl ||
      (channelId ? `/api/v1/channels/${channelId}/members` : ""),
    editorRef: editorRef as React.RefObject<HTMLElement | null>,
    enabled: !disabled && !!(mentionMembersUrl || channelId),
  });

  // Keyboard shortcuts (Enter to submit, Shift+Enter for list items)
  useTrixShortcuts({
    editorRef: editorRef as React.RefObject<TrixEditorElement | null>,
    onSubmit,
    isAutocompleteOpen: mentionAutocomplete.isOpen,
    disabled,
  });

  return (
    <div ref={containerRef} className="relative rounded-sm overflow-hidden">
      <input type="hidden" name={inputName} id={inputId} />
      <trix-editor
        input={inputId}
        placeholder={placeholder}
        className={className || "chat-trix-editor"}
        contentEditable={!disabled}
        ref={editorRef as React.RefObject<any>}
        {...(trixEditorDataAttributes || {})}
      />

      {/* Mention autocomplete dropdown */}
      <MentionAutocompleteDropdown
        isOpen={mentionAutocomplete.isOpen}
        members={mentionAutocomplete.filteredMembers}
        selectedIndex={mentionAutocomplete.selectedIndex}
        position={mentionAutocomplete.position}
        onSelectMember={mentionAutocomplete.selectMember}
      />

      {showSendButton && (
        <template data-trix-send-button-template>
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
      )}

      <UploadProgress
        isVisible={uploadState.isUploading}
        progress={uploadState.progress}
        position={uploadState.progressPosition}
      />
    </div>
  );
};
