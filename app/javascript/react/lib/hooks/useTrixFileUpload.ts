import { useCallback, useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import { toast } from "sonner";
import { getCSRFToken } from "../utils/csrf";
import { organizationHeaders } from "../utils/tabOrganization";
import { focusPopsKeyboard } from "../utils/browser_detection";
import {
  ATTACHMENT_TOO_LARGE_ERROR,
  MAX_ATTACHMENT_SIZE,
} from "../utils/attachmentLimits";
import { downscaleImage, isDownscalablePhoto } from "../utils/downscaleImage";
import { isVoiceClipName } from "../utils/voiceClip";
import { policyDenial } from "../utils/policyDenial";
import type { TrixAttachment, TrixEditorElement } from "../types/trix";
import { useTrixUploadProgress } from "./useTrixUploadProgress";
import {
  PendingUploads,
  blobIdOfAttachment,
  handleAttachmentClick,
  renderDeleteButtonsWithTrix,
} from "../utils/trixAttachmentDelete";

export interface UseTrixFileUploadOptions {
  editorRef: RefObject<TrixEditorElement | null>;
  uploadUrl: string;
  deleteUrl: string;
  /**
   * The conversation the editor writes to (e.g. its input id). When it
   * changes, the uploads left in the editor are deleted, as on unmount.
   */
  scope?: string;
}

export interface UseTrixFileUploadState {
  isUploading: boolean;
  /** Number of uploads still in flight; sending must wait until it is 0. */
  pendingUploads: number;
  progress: number;
  progressPosition: { bottom: number; left: number } | null;
  /** A host upload policy's reason for refusing a file, until dismissed */
  policyNotice: string | null;
  dismissPolicyNotice: () => void;
}

// Map editor elements to their upload handlers so we can intercept
// trix-attachment-add at the document level before ActionText.
const editorUploadHandlers = new WeakMap<
  HTMLElement,
  (attachment: TrixAttachment) => Promise<unknown> | undefined
>();
let globalInterceptionInitialized = false;

function ensureGlobalInterception() {
  if (globalInterceptionInitialized) return;
  globalInterceptionInitialized = true;

  document.addEventListener(
    "trix-attachment-add",
    (event: Event) => {
      const customEvent = event as unknown as {
        target: EventTarget | null;
        attachment?: unknown;
        stopImmediatePropagation: () => void;
      };
      const editorElement = customEvent.target as HTMLElement | null;
      if (!editorElement || editorElement.tagName !== "TRIX-EDITOR") return;

      const handler = editorUploadHandlers.get(editorElement);
      if (!handler) return; // Not a React-managed editor

      const attachment = customEvent.attachment as TrixAttachment | undefined;
      const attrs = attachment?.getAttributes?.();
      const url =
        attrs && typeof attrs === "object"
          ? (attrs as Record<string, unknown>).url
          : undefined;
      if (attachment && attachment.file && !url) {
        // Prevent ActionText from handling direct uploads
        customEvent.stopImmediatePropagation();
        // A failed upload has already shown its error: the server's message
        // in a toast, an upload policy's reason next to the composer
        handler(attachment)?.catch(() => {});
        startLineAfterUpload(editorElement as TrixEditorElement, attachment);
      }
    },
    true // capture phase - run before ActionText's handlers
  );
}

/**
 * Trix keeps a zero-width character (its cursor target) right after each
 * attachment, and puts the caret after it. A word typed there starts with
 * that character, so Android's Gboard stops suggesting, autocorrecting and
 * capitalising (PCORE-701). On a touch keyboard, a file added at the end of
 * a line, where the user is about to type, moves the caret to a new line.
 *
 * Only while the editor has focus: a voice clip is sent as it is.
 */
function startLineAfterUpload(
  editorElement: TrixEditorElement,
  attachment: TrixAttachment
): void {
  if (!focusPopsKeyboard() || document.activeElement !== editorElement) return;
  // Once Trix has put the caret after the inserted files
  setTimeout(() => {
    const editor = editorElement.editor;
    if (!editor) return;
    const [start, end] = editor.getSelectedRange();
    const doc = editor.getDocument();
    const range = doc.getRangeOfAttachment?.(attachment);
    if (start !== end || range?.[1] !== end) return;
    if (doc.toString().charAt(end) !== "\n") return;
    editor.insertLineBreak();
  }, 0);
}

/**
 * Trix previews a new image from its file (a blob: URL) and, once the upload
 * sets its url, from the server; that second preload revokes the blob. When
 * the file's preload finished last, the preview went back to the revoked blob
 * and showed a broken image (PCORE-706). Once uploaded, a preview from the
 * file is ignored.
 */
function keepUploadedPreview(attachment: TrixAttachment): void {
  const trixAttachment = attachment.attachment ?? attachment;
  const setPreviewURL = trixAttachment.setPreviewURL;
  if (!setPreviewURL) return;
  trixAttachment.setPreviewURL = function (url: string) {
    if (url?.startsWith("blob:")) return;
    return setPreviewURL.call(this, url);
  };
}

export function useTrixFileUpload(
  options: UseTrixFileUploadOptions
): UseTrixFileUploadState {
  const { editorRef, uploadUrl, deleteUrl, scope } = options;

  // Before the editor first renders an attachment
  renderDeleteButtonsWithTrix();

  const {
    isUploading,
    progress,
    progressPosition,
    showProgress,
    hideProgress,
  } = useTrixUploadProgress(editorRef);

  // Count in-flight uploads so concurrent uploads keep the progress UI (and
  // the send button's disabled state) until the last one settles.
  const pendingUploadsRef = useRef(0);

  // Files uploaded from this editor. Only these may be deleted from the
  // server when their attachment is removed; files already in a message stay.
  const ownUploadsRef = useRef<PendingUploads | null>(null);
  if (!ownUploadsRef.current) {
    ownUploadsRef.current = new PendingUploads(deleteUrl);
  }
  // Attachments the user removed before their upload finished
  const removedWhileUploadingRef = useRef(new WeakSet<TrixAttachment>());
  const [pendingUploads, setPendingUploads] = useState(0);
  const [policyNotice, setPolicyNotice] = useState<string | null>(null);
  const dismissPolicyNotice = useCallback(() => setPolicyNotice(null), []);

  // The reason was about this conversation's composer
  useEffect(() => {
    setPolicyNotice(null);
  }, [scope]);

  const startUpload = useCallback(() => {
    pendingUploadsRef.current += 1;
    setPendingUploads(pendingUploadsRef.current);
  }, []);

  const finishUpload = useCallback(() => {
    pendingUploadsRef.current = Math.max(0, pendingUploadsRef.current - 1);
    setPendingUploads(pendingUploadsRef.current);
    if (pendingUploadsRef.current === 0) hideProgress();
  }, [hideProgress]);

  const uploadAttachment = useCallback(
    async (attachment: TrixAttachment) => {
      const original: File | null = attachment.file ?? null;
      if (!original) return;

      // A photo is resized first, as in Slack; the bar shows 0 % meanwhile
      // so a big photo doesn't look stuck. Anything else goes on at once.
      const resizing = isDownscalablePhoto(original);
      if (resizing) {
        startUpload();
        showProgress(0);
      }
      const file = resizing ? await downscaleImage(original) : original;

      // Before sending it: the server would refuse it after the whole upload
      if (file.size > MAX_ATTACHMENT_SIZE) {
        attachment.remove();
        if (resizing) finishUpload();
        toast.error(`${file.name}: ${ATTACHMENT_TOO_LARGE_ERROR}`);
        return;
      }

      if (file !== original) {
        // The caption under the preview: the name and size actually sent
        attachment.setAttributes({
          filename: file.name,
          filesize: file.size,
          contentType: file.type,
        });
      }

      if (!resizing) {
        startUpload();
        showProgress(0);
      }

      const formData = new FormData();
      formData.append("file", file);
      // For the server's upload policy (UploadPolicy kinds)
      formData.append(
        "kind",
        isVoiceClipName(file.name) ? "voice_clip" : "attachment"
      );

      const xhr = new XMLHttpRequest();

      return new Promise((resolve, reject) => {
        xhr.upload.addEventListener("progress", (e) => {
          if (e.lengthComputable) {
            const percentComplete = (e.loaded / e.total) * 100;
            showProgress(percentComplete);
          }
        });

        xhr.addEventListener("load", () => {
          if (xhr.status >= 200 && xhr.status < 300) {
            try {
              const response = JSON.parse(xhr.responseText) as {
                success?: boolean;
                url?: string;
                blob_id?: string;
                sgid?: string;
                errors?: unknown;
                error?: string;
              };
              if (response.success && response.url && response.blob_id) {
                const attributes: Record<string, unknown> = {
                  url: response.url,
                  href: response.url,
                  "data-trix-blob-id": response.blob_id,
                };

                if (response.sgid) {
                  attributes.sgid = response.sgid;
                }

                const uploads = ownUploadsRef.current!;
                uploads.add(String(response.blob_id));
                keepUploadedPreview(attachment);
                attachment.setAttributes(attributes);
                if (removedWhileUploadingRef.current.has(attachment)) {
                  removedWhileUploadingRef.current.delete(attachment);
                  uploads.remove(String(response.blob_id));
                }

                if (attachment.setUploadProgress) {
                  attachment.setUploadProgress(100);
                }

                finishUpload();
                resolve(response);
              } else {
                const errorMessage = response.errors
                  ? Array.isArray(response.errors)
                    ? (response.errors as string[]).join(", ")
                    : String(response.errors)
                  : response.error || "Upload failed";

                attachment.remove();
                finishUpload();
                toast.error(errorMessage);
                reject(new Error(errorMessage));
              }
            } catch (error) {
              const errorMessage = "Failed to parse response";
              attachment.remove();
              finishUpload();
              toast.error(errorMessage);
              reject(error instanceof Error ? error : new Error(errorMessage));
            }
          } else {
            try {
              const error = JSON.parse(xhr.responseText) as {
                errors?: unknown;
                error?: string;
              };
              // A host's upload policy: its reason stays next to the
              // composer, where a toast would be gone before it is read
              const reason = policyDenial(xhr.status, error);
              if (reason) {
                attachment.remove();
                finishUpload();
                setPolicyNotice(reason);
                reject(new Error(reason));
                return;
              }
              const errorMessage = error.errors
                ? Array.isArray(error.errors)
                  ? (error.errors as string[]).join(", ")
                  : String(error.errors)
                : error.error || "Upload failed";

              attachment.remove();
              finishUpload();
              toast.error(errorMessage);
              reject(new Error(errorMessage));
            } catch {
              const errorMessage = `Upload failed with status ${xhr.status}`;
              attachment.remove();
              finishUpload();
              toast.error(errorMessage);
              reject(new Error(errorMessage));
            }
          }
        });

        xhr.addEventListener("error", () => {
          const errorMessage = "Network error during upload";
          attachment.remove();
          finishUpload();
          toast.error(errorMessage);
          reject(new Error(errorMessage));
        });

        xhr.open("POST", uploadUrl);
        xhr.setRequestHeader("X-CSRF-Token", getCSRFToken());
        Object.entries(organizationHeaders()).forEach(([name, value]) =>
          xhr.setRequestHeader(name, value)
        );
        xhr.send(formData);
      });
    },
    [
      showProgress,
      startUpload,
      finishUpload,
      uploadUrl,
    ]
  );

  useEffect(() => {
    const editor = editorRef.current as unknown as HTMLElement | null;
    if (!editor) return;

    ensureGlobalInterception();
    editorUploadHandlers.set(editor, uploadAttachment);

    const uploads = ownUploadsRef.current!;
    uploads.deleteUrl = deleteUrl;
    const removedWhileUploading = removedWhileUploadingRef.current;

    const handleClick = (event: MouseEvent) => {
      handleAttachmentClick(event, editorRef, uploads);
    };

    const handleInput = (event: Event) => uploads.noteInput(event);

    // Fired for every removal, including loadHTML() when sending, editing or
    // restoring a draft, so only the user's own removals delete the file
    const handleAttachmentRemove = (event: Event) => {
      if (!uploads.isUserRemoving) return;
      const attachment = (event as unknown as { attachment?: TrixAttachment })
        .attachment;
      if (!attachment) return;
      const blobId = blobIdOfAttachment(attachment);
      if (blobId) {
        uploads.remove(blobId);
      } else if (attachment.file) {
        removedWhileUploading.add(attachment);
      }
    };

    // Undo or paste brings a removed attachment back: keep its file, or drop
    // the attachment again if the file is already gone
    const handleAttachmentAdd = (event: Event) => {
      const attachment = (event as unknown as { attachment?: TrixAttachment })
        .attachment;
      if (!attachment) return;
      removedWhileUploading.delete(attachment);
      const blobId = blobIdOfAttachment(attachment);
      if (!blobId) return;
      if (uploads.wasDeleted(blobId)) {
        setTimeout(() => attachment.remove(), 0);
      } else {
        uploads.restore(blobId);
      }
    };

    // Before Trix's own click handling selects the attachment
    editor.addEventListener("click", handleClick, true);
    editor.addEventListener("keydown", handleInput, true);
    editor.addEventListener("beforeinput", handleInput, true);
    editor.addEventListener("trix-attachment-remove", handleAttachmentRemove);
    editor.addEventListener("trix-attachment-add", handleAttachmentAdd);

    return () => {
      editorUploadHandlers.delete(editor);
      editor.removeEventListener("click", handleClick, true);
      editor.removeEventListener("keydown", handleInput, true);
      editor.removeEventListener("beforeinput", handleInput, true);
      editor.removeEventListener("trix-attachment-remove", handleAttachmentRemove);
      editor.removeEventListener("trix-attachment-add", handleAttachmentAdd);
    };
  }, [editorRef, uploadAttachment, deleteUrl]);

  // Removed uploads still in their undo window are deleted when the page is
  // closed or the composer goes away
  useEffect(() => {
    const uploads = ownUploadsRef.current!;
    const flush = () => uploads.flush();
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, []);

  // Drafts don't keep attachments, so uploads still in the editor are lost
  // when it is left: switched to another conversation (before useDraft loads
  // that draft), unmounted or the page closed. Delete them; whatever this
  // misses is swept by PurgeAbandonedUploadsJob.
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    const uploads = ownUploadsRef.current!;
    const onPageHide = (event: PageTransitionEvent) => {
      // Kept in the back/forward cache, the page may come back as it was
      if (!event.persisted) uploads.discard(editor, true);
    };
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      uploads.discard(editor);
    };
  }, [editorRef, scope]);

  return {
    isUploading,
    pendingUploads,
    progress,
    progressPosition,
    policyNotice,
    dismissPolicyNotice,
  };
}
