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
      return parsed["data-trix-blob-id"] || parsed.sgid || null;
    } catch {
      // Ignore parse errors
    }
  }

  return null;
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
  editorRef: React.RefObject<TrixEditorElement | null>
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
          void deleteAttachmentOnServer(blobId, deleteUrl);
        }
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
  deleteUrl: string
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
    const blobId = extractBlobIdFromElement(attachmentFigure);
    attachmentFigure.remove();

    const editorEl = editorRef.current;
    if (editorEl?.editor) {
      setTimeout(() => {
        editorEl.dispatchEvent(new Event("trix-change", { bubbles: true }));
      }, 10);
    }

    if (blobId) {
      void deleteAttachmentOnServer(blobId, deleteUrl);
    }
    return;
  }

  const link = attachmentFigure.querySelector<HTMLAnchorElement>("a[href]");
  if (link && link.href) {
    event.preventDefault();
    window.open(link.href, "_blank");
  }
}

