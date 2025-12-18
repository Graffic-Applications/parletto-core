import { useCallback, useEffect, useState } from "react";
import type { RefObject } from "react";
import { toast } from "sonner";
import { getCSRFToken } from "../utils/csrf";
import type { TrixAttachment, TrixEditorElement } from "../types/trix";

export interface UseTrixFileUploadOptions {
  editorRef: RefObject<TrixEditorElement | null>;
  uploadUrl: string;
  deleteUrl: string;
  maxFileSize?: number; // bytes
  maxFileSizeMB?: number; // for display
}

export interface UseTrixFileUploadState {
  isUploading: boolean;
  progress: number;
  progressPosition: { bottom: number; left: number } | null;
}

// Map editor elements to their upload handlers so we can intercept
// trix-attachment-add at the document level before ActionText.
const editorUploadHandlers = new WeakMap<
  HTMLElement,
  (attachment: TrixAttachment) => void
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
        handler(attachment);
      }
    },
    true // capture phase - run before ActionText's handlers
  );
}

function findToolbarForEditor(editor: HTMLElement): HTMLElement | null {
  let toolbar = editor.previousElementSibling as HTMLElement | null;
  if (toolbar && toolbar.tagName === "TRIX-TOOLBAR") {
    return toolbar;
  }
  toolbar = editor.parentElement?.querySelector("trix-toolbar") || null;
  return toolbar;
}

function extractBlobIdFromElement(element: HTMLElement): string | null {
  if (!element) return null;

  const directId = element.getAttribute("data-trix-blob-id");
  if (directId) return directId;

  const attachmentData = element.getAttribute("data-trix-attachment");
  if (attachmentData) {
    try {
      const parsed = JSON.parse(attachmentData);
      return parsed["data-trix-blob-id"] || parsed.sgid || null;
    } catch {
      // Ignore parse errors
    }
  }

  return null;
}

export function useTrixFileUpload(
  options: UseTrixFileUploadOptions
): UseTrixFileUploadState {
  const {
    editorRef,
    uploadUrl,
    deleteUrl,
    maxFileSize = 5 * 1024 * 1024,
    maxFileSizeMB = 5,
  } = options;

  const [isUploading, setIsUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressPosition, setProgressPosition] = useState<{
    bottom: number;
    left: number;
  } | null>(null);

  const showProgress = useCallback(
    (percent: number) => {
      const editor = editorRef.current as unknown as HTMLElement | null;
      if (!editor) return;

      const toolbar = findToolbarForEditor(editor);
      if (!toolbar) return;

      const rect = toolbar.getBoundingClientRect();
      const bottom = window.innerHeight - rect.top + 8;
      const left = rect.left;

      setIsUploading(true);
      setProgress(Math.min(100, Math.max(0, percent)));
      setProgressPosition({ bottom, left });
    },
    [editorRef]
  );

  const hideProgress = useCallback(() => {
    setIsUploading(false);
    setProgress(0);
    setProgressPosition(null);
  }, []);

  const deleteAttachmentOnServer = useCallback(
    async (blobId: string | null) => {
      if (!blobId) return;
      try {
        const url = deleteUrl.replace(/__BLOB_ID__/g, blobId);
        const response = await fetch(url, {
          method: "DELETE",
          headers: {
            "X-CSRF-Token": getCSRFToken(),
            "Content-Type": "application/json",
          },
        });
        if (!response.ok) {
          console.error("Failed to delete attachment:", blobId);
        }
      } catch (error) {
        console.error("Error deleting attachment:", error);
      }
    },
    [deleteUrl]
  );

  const uploadAttachment = useCallback(
    async (attachment: TrixAttachment) => {
      const file: File | null = attachment.file ?? null;
      if (!file) return;

      if (file.size > maxFileSize) {
        const fileSizeMB = (file.size / (1024 * 1024)).toFixed(2);
        const errorMessage = `File size (${fileSizeMB}MB) exceeds the maximum allowed size of ${maxFileSizeMB}MB`;

        attachment.remove();
        toast.error(errorMessage);
        return Promise.reject(new Error(errorMessage));
      }

      showProgress(0);

      const formData = new FormData();
      formData.append("file", file);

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

                attachment.setAttributes(attributes);

                if (attachment.setUploadProgress) {
                  attachment.setUploadProgress(100);
                }

                hideProgress();
                resolve(response);
              } else {
                const errorMessage = response.errors
                  ? Array.isArray(response.errors)
                    ? (response.errors as string[]).join(", ")
                    : String(response.errors)
                  : response.error || "Upload failed";

                attachment.remove();
                hideProgress();
                toast.error(errorMessage);
                reject(new Error(errorMessage));
              }
            } catch (error) {
              const errorMessage = "Failed to parse response";
              attachment.remove();
              hideProgress();
              toast.error(errorMessage);
              reject(error instanceof Error ? error : new Error(errorMessage));
            }
          } else {
            try {
              const error = JSON.parse(xhr.responseText) as {
                errors?: unknown;
                error?: string;
              };
              const errorMessage = error.errors
                ? Array.isArray(error.errors)
                  ? (error.errors as string[]).join(", ")
                  : String(error.errors)
                : error.error || "Upload failed";

              attachment.remove();
              hideProgress();
              toast.error(errorMessage);
              reject(new Error(errorMessage));
            } catch {
              const errorMessage = `Upload failed with status ${xhr.status}`;
              attachment.remove();
              hideProgress();
              toast.error(errorMessage);
              reject(new Error(errorMessage));
            }
          }
        });

        xhr.addEventListener("error", () => {
          const errorMessage = "Network error during upload";
          attachment.remove();
          hideProgress();
          toast.error(errorMessage);
          reject(new Error(errorMessage));
        });

        xhr.open("POST", uploadUrl);
        xhr.setRequestHeader("X-CSRF-Token", getCSRFToken());
        xhr.send(formData);
      });
    },
    [maxFileSize, maxFileSizeMB, showProgress, hideProgress, uploadUrl]
  );

  const addDeleteButtonsToAttachments = useCallback(() => {
    const editor = editorRef.current as unknown as HTMLElement | null;
    if (!editor) return;

    const attachments = editor.querySelectorAll<HTMLElement>(
      "figure[data-trix-attachment]"
    );

    attachments.forEach((figure) => {
      const figcaption = figure.querySelector<HTMLElement>(
        "figcaption.attachment__caption"
      );
      if (figcaption && !figcaption.querySelector(".attachment-delete")) {
        const deleteButton = document.createElement("button");
        deleteButton.type = "button";
        deleteButton.className = "attachment-delete";
        deleteButton.setAttribute("aria-label", "Remove attachment");
        deleteButton.innerHTML = `
          <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M18 6 6 18"/>
            <path d="m6 6 12 12"/>
          </svg>
        `;

        deleteButton.addEventListener("click", (event) => {
          event.preventDefault();
          event.stopPropagation();

          const blobId = extractBlobIdFromElement(figure);
          figure.remove();

          const editorEl = editorRef.current;
          if (editorEl?.editor) {
            setTimeout(() => {
              editorEl.dispatchEvent(
                new Event("trix-change", { bubbles: true })
              );
            }, 10);
          }

          if (blobId) {
            void deleteAttachmentOnServer(blobId);
          }
        });

        figcaption.appendChild(deleteButton);
      }
    });
  }, [deleteAttachmentOnServer, editorRef]);

  useEffect(() => {
    const editor = editorRef.current as unknown as HTMLElement | null;
    if (!editor) return;

    ensureGlobalInterception();
    editorUploadHandlers.set(editor, uploadAttachment);

    const handleChange = () => {
      addDeleteButtonsToAttachments();
    };

    const handleClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;

      const attachmentFigure = target.closest<HTMLElement>(
        "figure[data-trix-attachment]"
      );
      if (!attachmentFigure) return;

      if (
        target.closest(".attachment-delete") ||
        target.classList.contains("attachment-delete")
      ) {
        event.preventDefault();
        event.stopPropagation();
        const blobId = extractBlobIdFromElement(attachmentFigure);
        attachmentFigure.remove();

        const editorEl = editorRef.current;
        if (editorEl?.editor) {
          setTimeout(() => {
            editorEl.dispatchEvent(new Event("trix-change", { bubbles: true }));
          }, 10);
        }

        if (blobId) {
          void deleteAttachmentOnServer(blobId);
        }
        return;
      }

      const link = attachmentFigure.querySelector<HTMLAnchorElement>("a[href]");
      if (link && link.href) {
        event.preventDefault();
        window.open(link.href, "_blank");
      }
    };

    editor.addEventListener("trix-change", handleChange);
    editor.addEventListener("click", handleClick);

    // Initial pass
    addDeleteButtonsToAttachments();

    return () => {
      editorUploadHandlers.delete(editor);
      editor.removeEventListener("trix-change", handleChange);
      editor.removeEventListener("click", handleClick);
    };
  }, [
    editorRef,
    uploadAttachment,
    addDeleteButtonsToAttachments,
    deleteAttachmentOnServer,
  ]);

  return { isUploading, progress, progressPosition };
}
