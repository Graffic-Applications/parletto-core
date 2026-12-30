import { useCallback, useRef } from "react";
import { toast } from "sonner";
import {
  buildTrimmedSubmission,
  PENDING_UPLOAD_MESSAGE,
  waitForEditorSync,
} from "../utils/messageSubmission";
import type { TrixEditorElement } from "../types/trix";
import { handleApiError } from "../utils/errorHandling";
import type { ConfirmBroadcast } from "./useBroadcastConfirm";

export interface UseMessageSubmissionOptions {
  formRef: React.RefObject<HTMLFormElement | null>;
  // Sends the message; optional with queue, which sends it instead
  onSubmit?: (
    content: string
  ) => Promise<{ success: boolean; redirect_url?: string }>;
  onSuccess?: () => void;
  // Return true when the error has been dealt with, to skip the error toast
  onError?: (error: unknown) => boolean | void;
  enabled?: boolean;
  /**
   * Sees the message before it is sent, for slash commands: return
   * { send } with the HTML to send instead, or { handled } when there is
   * nothing to send. A handled command clears the composer and runs onSuccess
   * when it worked, and leaves the text in place when it didn't.
   */
  /**
   * Sends the message in the background instead of awaiting onSubmit: the
   * composer is cleared and onSuccess runs at once, and the message shows in
   * the list as pending until the server has it (queuePendingMessage,
   * PCORE-874). "Send later" still goes through its own onSubmit.
   */
  queue?: (content: string) => void;
  intercept?: (message: {
    html: string;
    /** The editor's plain text, untrimmed */
    text: string;
  }) => Promise<InterceptResult> | InterceptResult;
  /**
   * Asks before a message with @channel or @here goes out
   * (useBroadcastConfirm): false keeps the text in the composer
   */
  confirmSend?: ConfirmBroadcast;
}

export type InterceptResult = { send: string } | { handled: boolean };

export interface SubmitOverrides {
  // Sends the content another way, e.g. "Send later"; defaults to onSubmit
  onSubmit?: NonNullable<UseMessageSubmissionOptions["onSubmit"]>;
  // Runs instead of onSuccess
  onSuccess?: () => void;
  // An edit: the message's content before it, so confirmSend asks only
  // about a keyword the edit adds
  editedFrom?: string;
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
  queue,
  intercept,
  confirmSend,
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

  // Set from the first Enter or tap until the send has finished: waiting for
  // the editor to sync, a slash command, and the request itself. A second
  // Enter or tap meanwhile is ignored, so a message can't go twice
  // (PCORE-716).
  const busyRef = useRef(false);

  const send = useCallback(async (overrides?: SubmitOverrides) => {
    await waitForEditorSync();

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

    // Slash commands apply to sending now, not to "Send later"
    let content = trimmedHtml;
    if (intercept && !overrides?.onSubmit) {
      // A command may wait on the API
      const outcome: InterceptResult = await intercept({
        html: trimmedHtml,
        text: editor.editor.getDocument().toString(),
      });
      if ("handled" in outcome) {
        if (outcome.handled) {
          clearEditor();
          onSuccess?.();
        }
        return;
      }
      content = outcome.send;
    }

    // Before "Send later" schedules it too, so it doesn't ask again when
    // it goes out
    if (confirmSend && !(await confirmSend(content, overrides?.editedFrom))) {
      return;
    }

    const submit = overrides?.onSubmit ?? onSubmit;
    if (queue && !overrides?.onSubmit) {
      clearEditor();
      queue(content);
      (overrides?.onSuccess ?? onSuccess)?.();
      return;
    }
    if (!submit) return;

    // Store content before clearing in case we need to restore on error
    const hiddenInput = form.querySelector(
      'input[name="message[content]"]'
    ) as HTMLInputElement | null;
    const storedContent = hiddenInput?.value || editor.innerHTML || "";

    // Clear the form immediately for better UX
    clearEditor();

    try {
      const result = await submit(content);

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
    formRef,
    onSubmit,
    onSuccess,
    onError,
    queue,
    intercept,
    confirmSend,
    clearEditor,
    restoreEditor,
  ]);

  const submitForm = useCallback(
    async (overrides?: SubmitOverrides) => {
      if (!enabled || !formRef.current || busyRef.current) return;
      busyRef.current = true;
      try {
        await send(overrides);
      } finally {
        busyRef.current = false;
      }
    },
    [enabled, formRef, send]
  );

  return {
    submitForm,
    clearEditor,
    restoreEditor,
  };
}
