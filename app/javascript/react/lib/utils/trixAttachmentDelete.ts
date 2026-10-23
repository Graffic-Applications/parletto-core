import { getCSRFToken } from "./csrf";
import type { TrixEditorElement } from "../types/trix";

export function extractBlobIdFromElement(element: HTMLElement): string | null {
  if (!element) return null;

  const directId = element.getAttribute("data-trix-blob-id");
  if (directId) return directId;

  const attachmentData = element.getAttribute("data-trix-attachment");
  if (attachmentData) {
    try {
      const parsed = JSON.parse(attachmentData);
      const id = parsed["data-trix-blob-id"] || parsed.sgid;
      return id ? String(id) : null;
    } catch {
      // Ignore parse errors
    }
  }

  return null;
}

/**
 * Removes the attachment from the editor, and deletes the file on the server
 * only if it was uploaded from this editor and not sent yet. Attachments that
 * were already in the message (when editing) belong to it: the server keeps
 * them (it answers 404 to a delete), so no request is made for them.
 */
function removeAttachment(
  figure: HTMLElement,
  editorRef: React.RefObject<TrixEditorElement | null>,
  deleteUrl: string,
  uploadedBlobIds: Set<string>
): void {
  const blobId = extractBlobIdFromElement(figure);
  figure.remove();

  const editorEl = editorRef.current;
  if (editorEl?.editor) {
    setTimeout(() => {
      editorEl.dispatchEvent(new Event("trix-change", { bubbles: true }));
    }, 10);
  }

  if (blobId && uploadedBlobIds.has(blobId)) {
    uploadedBlobIds.delete(blobId);
    void deleteAttachmentOnServer(blobId, deleteUrl);
  }
}

export async function deleteAttachmentOnServer(
  blobId: string | null,
  deleteUrl: string
): Promise<void> {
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
}

/**
 * Add delete buttons to attachment figures in the editor
 */
export function addDeleteButtonsToAttachments(
  editor: HTMLElement,
  deleteUrl: string,
  editorRef: React.RefObject<TrixEditorElement | null>,
  uploadedBlobIds: Set<string>
): void {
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
      // Trix re-renders the editor (dropping this button) on any change it
      // didn't make itself, unless the node is marked mutable
      deleteButton.setAttribute("data-trix-mutable", "true");
      deleteButton.innerHTML = `
        <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M18 6 6 18"/>
          <path d="m6 6 12 12"/>
        </svg>
      `;

      deleteButton.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        removeAttachment(figure, editorRef, deleteUrl, uploadedBlobIds);
      });

      figcaption.appendChild(deleteButton);
    }
  });
}

/**
 * Handle click events on attachments (delete button or link)
 */
export function handleAttachmentClick(
  event: MouseEvent,
  editorRef: React.RefObject<TrixEditorElement | null>,
  deleteUrl: string,
  uploadedBlobIds: Set<string>
): void {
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
    removeAttachment(attachmentFigure, editorRef, deleteUrl, uploadedBlobIds);
    return;
  }

  const link = attachmentFigure.querySelector<HTMLAnchorElement>("a[href]");
  if (link && link.href) {
    event.preventDefault();
    window.open(link.href, "_blank");
  }
}
