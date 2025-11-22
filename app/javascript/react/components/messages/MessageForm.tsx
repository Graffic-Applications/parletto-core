import React, { useEffect, useRef } from "react";
import { useMentionAutocomplete } from "../../lib/hooks/useMentionAutocomplete";
import { MentionAutocompleteDropdown } from "./MentionAutocompleteDropdown";

// Declare Stimulus global type
declare global {
  interface Window {
    Stimulus?: {
      load?: (element?: Element) => void;
      start?: () => void;
    };
  }
}

// Declare trix-editor as a valid JSX element
declare module "react" {
  namespace JSX {
    interface IntrinsicElements {
      "trix-editor": React.DetailedHTMLProps<
        React.HTMLAttributes<HTMLElement> & {
          input?: string;
          placeholder?: string;
        },
        HTMLElement
      >;
    }
  }
}

// Declare Trix editor element type
interface TrixEditorElement extends HTMLElement {
  editor?: {
    getDocument: () => any;
    getSelectedRange: () => [number, number];
    setSelectedRange: (range: [number, number]) => void;
    insertString: (string: string) => void;
    insertAttachment: (attachment: any) => void;
    loadHTML: (html: string) => void;
  };
}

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
  const trixEditorRef = useRef<HTMLElement>(null);

  // Ensure Stimulus controllers connect to React-rendered elements
  // Stimulus should auto-connect, but we need to wait for Trix to fully initialize
  useEffect(() => {
    if (!containerRef.current) return;

    // Wait for Trix editor and toolbar to be ready
    const ensureControllersConnected = () => {
      const trixEditor = containerRef.current?.querySelector(
        "trix-editor"
      ) as TrixEditorElement | null;
      if (!trixEditor) return;

      // Check if Trix is initialized and toolbar exists
      const checkReady = () => {
        const toolbar = trixEditor.previousElementSibling;
        const isReady =
          trixEditor.editor && toolbar && toolbar.tagName === "TRIX-TOOLBAR";

        if (isReady) {
          // Stimulus should auto-connect to elements with data-controller attributes
          // No manual intervention needed
        } else {
          setTimeout(checkReady, 50);
        }
      };

      if (trixEditor.editor) {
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
  }, []);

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
  const membersUrl = `/channels/${channelId}/members`;
  const formAction = `/api/v1/channels/${channelId}/messages`;
  const maxFileSize = 5 * 1024 * 1024; // 5MB in bytes
  const maxFileSizeMB = 5;

  // Setup mention autocomplete
  const mentionAutocomplete = useMentionAutocomplete({
    membersUrl,
    editorRef: trixEditorRef,
    enabled: !channelArchived,
  });

  // Set trix editor ref when it's available
  useEffect(() => {
    if (containerRef.current) {
      const trixEditor = containerRef.current.querySelector("trix-editor");
      if (trixEditor) {
        trixEditorRef.current = trixEditor as HTMLElement;
      }
    }
  }, []);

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
          <div
            className="relative rounded-sm overflow-hidden"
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
              id={`message_content_${channelId}`}
            />
            <trix-editor
              input={`message_content_${channelId}`}
              placeholder="Type a message…"
              className="chat-trix-editor"
              data-message-form-target="content"
              data-auto-resize-target="content"
              data-trix-icons-target="editor"
              data-trix-file-upload-target="editor"
              data-channel-archived={channelArchived ? "true" : "false"}
              contentEditable={!channelArchived}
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
        </div>
      </form>
    </div>
  );
};
