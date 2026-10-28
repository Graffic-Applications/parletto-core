import { useCallback, useRef } from "react";
import { toast } from "sonner";
import {
  buildTrimmedSubmission,
  PENDING_UPLOAD_MESSAGE,
  waitForEditorSync,
} from "../utils/messageSubmission";
import type { TrixEditorElement } from "../types/trix";
import { handleApiError } from "../utils/errorHandling";

export interface UseMessageSubmissionOptions {
  formRef: React.RefObject<HTMLFormElement | null>;
  onSubmit: (
    content: string
  ) => Promise<{ success: boolean; redirect_url?: string }>;
  onSuccess?: () => void;
  // Return true when the error has been dealt with, to skip the error toast
  onError?: (error: unknown) => boolean | void;
  enabled?: boolean;
}

export interface SubmitOverrides {
  // Sends the content another way, e.g. "Send later"; defaults to onSubmit
  onSubmit?: UseMessageSubmissionOptions["onSubmit"];
  // Runs instead of onSuccess
  onSuccess?: () => void;
}

export interface UseMessageSubmissionReturn {
  submitForm: (overrides?: SubmitOverrides) => Promise<void>;
  clearEditor: () => void;
  restoreEditor: (content: string) => void;
}

/**
 * Hook to handle message form submission with common logic:
 * - Content trimming and validation
 * - Blocking submit while an attachment is still uploading
 * - Editor clearing/restoration
 * - Error handling
 */
export function useMessageSubmission({
  formRef,
  onSubmit,
  onSuccess,
  onError,
  enabled = true,
}: UseMessageSubmissionOptions): UseMessageSubmissionReturn {
  const clearEditor = useCallback(() => {
    const editor = formRef.current?.querySelector(
      "trix-editor"
    ) as TrixEditorElement | null;
    if (editor?.editor) {
      editor.editor.loadHTML("");
      const hiddenInput = formRef.current?.querySelector(
        'input[name="message[content]"]'
      ) as HTMLInputElement | null;
      if (hiddenInput) {
        hiddenInput.value = "";
      }
    }
  }, [formRef]);

  const restoreEditor = useCallback(
    (content: string) => {
      const editor = formRef.current?.querySelector(
        "trix-editor"
      ) as TrixEditorElement | null;
      if (editor?.editor) {
        editor.editor.loadHTML(content);
        const hiddenInput = formRef.current?.querySelector(
          'input[name="message[content]"]'
        ) as HTMLInputElement | null;
        if (hiddenInput) {
          hiddenInput.value = content;
        }
      }
    },
    [formRef]
  );

  // Set while waiting for the editor to sync, so a second Enter in the same
  // frame doesn't send the message twice
  const syncingRef = useRef(false);

  const submitForm = useCallback(async (overrides?: SubmitOverrides) => {
    if (!enabled || !formRef.current || syncingRef.current) return;

    syncingRef.current = true;
    try {
      await waitForEditorSync();
    } finally {
      syncingRef.current = false;
    }

    const form = formRef.current;
    if (!form) return;
    const editor = form.querySelector(
      "trix-editor"
    ) as TrixEditorElement | null;
    if (!editor || !editor.editor) return;

    // Build trimmed submission data
    const { trimmedHtml, isBlank, hasPendingUploads } = buildTrimmedSubmission({
      form,
      contentElement: editor,
    });

    if (hasPendingUploads) {
      toast.info(PENDING_UPLOAD_MESSAGE, { id: "pending-upload" });
      return;
    }

    if (isBlank) return;

    // Double-check that we have content
    if (!trimmedHtml || trimmedHtml.trim() === "") {
      console.warn("Content is empty after trimming");
      return;
    }

    // Store content before clearing in case we need to restore on error
    const hiddenInput = form.querySelector(
      'input[name="message[content]"]'
    ) as HTMLInputElement | null;
    const storedContent = hiddenInput?.value || editor.innerHTML || "";

    // Clear the form immediately for better UX
    clearEditor();

    try {
      const result = await (overrides?.onSubmit ?? onSubmit)(trimmedHtml);

      if (result.success) {
        if (result.redirect_url) {
          window.location.href = result.redirect_url;
        } else {
          (overrides?.onSuccess ?? onSuccess)?.();
        }
      } else {
        // Restore content on failure
        restoreEditor(storedContent);
        onError?.(new Error("Submission failed"));
      }
    } catch (error) {
      restoreEditor(storedContent);
      if (onError?.(error) !== true) {
        console.error("Error submitting message:", error);
        handleApiError(error, "Failed to send message. Please try again.");
      }
    }
  }, [
    enabled,
    formRef,
    onSubmit,
    onSuccess,
    onError,
    clearEditor,
    restoreEditor,
  ]);

  return {
    submitForm,
    clearEditor,
    restoreEditor,
  };
}
