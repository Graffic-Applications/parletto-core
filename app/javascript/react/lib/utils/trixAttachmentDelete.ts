import { getCSRFToken } from "./csrf";
import { organizationHeaders } from "./tabOrganization";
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

// How long a removed upload waits before it is deleted on the server, so
// undo (or pasting it back) can still bring it back.
export const UNDO_GRACE_MS = 5000;

// Input types that remove content on purpose. Cut and drag are left out: the
// attachment is usually about to be pasted or dropped back.
function isUserDeletion(inputType: string): boolean {
  return (
    inputType.startsWith("delete") &&
    inputType !== "deleteByCut" &&
    inputType !== "deleteByDrag"
  );
}

/**
 * The files uploaded from one editor that aren't sent yet. Only these may be
 * deleted from the server when their attachment is removed: attachments that
 * were already in the message (when editing) or restored from a draft belong
 * elsewhere, and the server refuses to delete them anyway.
 *
 * Trix fires trix-attachment-remove for every removal, including
 * editor.loadHTML("") right before a message is sent, so a removal only
 * deletes the file if the user did it (Backspace/Delete or the x button).
 */
export class PendingUploads {
  deleteUrl: string;
  private uploaded = new Set<string>();
  private scheduled = new Map<string, ReturnType<typeof setTimeout>>();
  private deleted = new Set<string>();
  private userRemoving = false;

  constructor(deleteUrl: string) {
    this.deleteUrl = deleteUrl;
  }

  add(blobId: string): void {
    this.uploaded.add(blobId);
  }

  has(blobId: string): boolean {
    return this.uploaded.has(blobId);
  }

  /** The user is about to remove content; removals until the next task are theirs. */
  markUserRemoval(): void {
    this.userRemoving = true;
    setTimeout(() => {
      this.userRemoving = false;
    }, 0);
  }

  /** From keydown/beforeinput: flags Backspace, Delete and other deletions. */
  noteInput(event: Event): void {
    if (event.type === "keydown") {
      const key = (event as KeyboardEvent).key;
      if (key === "Backspace" || key === "Delete") this.markUserRemoval();
    } else if (event.type === "beforeinput") {
      if (isUserDeletion((event as InputEvent).inputType ?? "")) {
        this.markUserRemoval();
      }
    }
  }

  get isUserRemoving(): boolean {
    return this.userRemoving;
  }

  /** The user removed this upload: delete it once the undo window has passed. */
  remove(blobId: string): void {
    if (!this.uploaded.has(blobId)) return;
    this.uploaded.delete(blobId);
    this.scheduled.set(
      blobId,
      setTimeout(() => this.deleteNow(blobId), UNDO_GRACE_MS)
    );
  }

  /** The attachment is back (undo, paste): keep the file. */
  restore(blobId: string): void {
    const timer = this.scheduled.get(blobId);
    if (timer === undefined) return;
    clearTimeout(timer);
    this.scheduled.delete(blobId);
    this.uploaded.add(blobId);
  }

  /** True once the file is gone from the server. */
  wasDeleted(blobId: string): boolean {
    return this.deleted.has(blobId);
  }

  /** Delete every removed upload now, e.g. when the page is closed. */
  flush(): void {
    for (const blobId of [...this.scheduled.keys()]) {
      this.deleteNow(blobId, true);
    }
  }

  /**
   * The composer is being left (unmounted, switched to another conversation,
   * page closed): delete the uploads still in it, since drafts don't keep
   * attachments. Uploads already sent aren't in the editor any more, and
   * nothing is deleted while a send is in flight (see markSending). Best
   * effort only: PurgeAbandonedUploadsJob sweeps whatever this misses.
   */
  discard(editor: TrixEditorElement, keepalive = false): void {
    if (editor.hasAttribute(SENDING_ATTRIBUTE)) return;
    for (const blobId of blobIdsInEditor(editor)) {
      if (!this.uploaded.has(blobId)) continue;
      this.uploaded.delete(blobId);
      this.deleteNow(blobId, keepalive);
    }
  }

  private deleteNow(blobId: string, keepalive = false): void {
    const timer = this.scheduled.get(blobId);
    if (timer !== undefined) clearTimeout(timer);
    this.scheduled.delete(blobId);
    this.deleted.add(blobId);
    void deleteAttachmentOnServer(blobId, this.deleteUrl, keepalive);
  }
}

export function blobIdOfAttachment(attachment: {
  getAttributes?: () => Record<string, unknown>;
}): string | null {
  const id = attachment.getAttributes?.()["data-trix-blob-id"];
  return id === undefined || id === null || id === "" ? null : String(id);
}

function blobIdsInEditor(editor: TrixEditorElement): string[] {
  const attachments = editor.editor?.getDocument().getAttachments?.();
  const ids = attachments
    ? attachments.map(blobIdOfAttachment)
    : Array.from(
        editor.querySelectorAll<HTMLElement>("figure[data-trix-attachment]"),
        extractBlobIdFromElement
      );
  return ids.filter((id): id is string => id !== null);
}

const SENDING_ATTRIBUTE = "data-sending";

/**
 * Marks the editor's content as being sent, for composers that keep their
 * content until the request is done. Leaving the composer meanwhile then
 * doesn't delete the uploads being sent (PendingUploads#discard).
 */
export function markSending(editor: Element | null | undefined): void {
  editor?.setAttribute(SENDING_ATTRIBUTE, "");
}

/** The send failed and the content stays in the composer. */
export function unmarkSending(editor: Element | null | undefined): void {
  editor?.removeAttribute(SENDING_ATTRIBUTE);
}

/**
 * Removes the attachment from Trix's document, so it doesn't come back on the
 * next render and Trix fires trix-attachment-remove (which can be undone).
 * Returns false if the figure has no attachment in the editor's document.
 */
function removeFromDocument(
  figure: HTMLElement,
  editorEl: TrixEditorElement | null
): boolean {
  const editor = editorEl?.editor;
  const id = parseInt(figure.dataset.trixId ?? "", 10);
  if (!editor?.deleteInDirection || Number.isNaN(id)) return false;

  const doc = editor.getDocument();
  const attachment = doc.getAttachmentById?.(id);
  const range = attachment && doc.getRangeOfAttachment?.(attachment);
  if (!range) return false;

  editor.recordUndoEntry?.("Delete Attachment");
  editor.setSelectedRange(range);
  editor.deleteInDirection("backward");
  return true;
}

/** Removes the attachment from the editor; see PendingUploads for the file. */
function removeAttachment(
  figure: HTMLElement,
  editorRef: React.RefObject<TrixEditorElement | null>,
  pendingUploads: PendingUploads
): void {
  const blobId = extractBlobIdFromElement(figure);
  pendingUploads.markUserRemoval();
  if (!removeFromDocument(figure, editorRef.current)) figure.remove();

  // Usually done already by the trix-attachment-remove handler, in which case
  // this does nothing
  if (blobId) pendingUploads.remove(blobId);
}

export async function deleteAttachmentOnServer(
  blobId: string | null,
  deleteUrl: string,
  keepalive = false
): Promise<void> {
  if (!blobId) return;
  try {
    const url = deleteUrl.replace(/__BLOB_ID__/g, blobId);
    const response = await fetch(url, {
      method: "DELETE",
      keepalive,
      headers: {
        "X-CSRF-Token": getCSRFToken(),
        "Content-Type": "application/json",
        ...organizationHeaders(),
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
 * Add delete buttons to the attachment figures under `root`. A press is
 * handled by handleAttachmentClick on the editor.
 */
export function addDeleteButtonsToAttachments(root: ParentNode): void {
  const attachments = root.querySelectorAll<HTMLElement>(
    "figure[data-trix-attachment]"
  );

  attachments.forEach((figure) => {
    // Image previews hide their caption, so their button sits on the image
    const container = figure.classList.contains("attachment--preview")
      ? figure
      : figure.querySelector<HTMLElement>("figcaption.attachment__caption");
    if (container && !figure.querySelector(".attachment-delete")) {
      const deleteButton = document.createElement("button");
      deleteButton.type = "button";
      deleteButton.className = "attachment-delete";
      deleteButton.setAttribute("aria-label", "Remove attachment");
      // Trix's mutation observer leaves the node alone
      deleteButton.setAttribute("data-trix-mutable", "true");
      deleteButton.innerHTML = `
        <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M18 6 6 18"/>
          <path d="m6 6 12 12"/>
        </svg>
      `;
      container.appendChild(deleteButton);
    }
  });
}

type DocumentViewPrototype = {
  element: Element;
  shadowElement: HTMLElement;
  render: (...args: unknown[]) => unknown;
};

let deleteButtonsRendered = false;

/**
 * Make Trix render the delete buttons itself, in every <trix-editor>.
 *
 * After each change Trix renders the document into a detached element and
 * compares its HTML with the editor's. Buttons added to the editor only were
 * a difference that never went away, so with an attachment in the message
 * every keystroke replaced the editor's whole content, the text being typed
 * included. That reset the keyboard: on Android, Gboard stopped suggesting,
 * autocorrecting and capitalising (PCORE-701). Rendered by Trix, the buttons
 * are in both, and Trix leaves the editor's DOM alone again.
 *
 * Only editors get them: Trix renders the same way into a plain <div> for
 * copying, which must not carry them.
 */
export function renderDeleteButtonsWithTrix(): void {
  if (deleteButtonsRendered) return;
  const DocumentView = (
    window as { Trix?: { views?: { DocumentView?: { prototype: DocumentViewPrototype } } } }
  ).Trix?.views?.DocumentView;
  if (!DocumentView) return;
  deleteButtonsRendered = true;
  const render = DocumentView.prototype.render;
  DocumentView.prototype.render = function (
    this: DocumentViewPrototype,
    ...args: unknown[]
  ) {
    const result = render.apply(this, args);
    if (this.element?.tagName === "TRIX-EDITOR") {
      addDeleteButtonsToAttachments(this.shadowElement);
    }
    return result;
  };
}

/**
 * Handle click events on attachments (delete button or link)
 */
export function handleAttachmentClick(
  event: MouseEvent,
  editorRef: React.RefObject<TrixEditorElement | null>,
  pendingUploads: PendingUploads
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
    removeAttachment(attachmentFigure, editorRef, pendingUploads);
    return;
  }

  const link = attachmentFigure.querySelector<HTMLAnchorElement>("a[href]");
  if (link && link.href) {
    event.preventDefault();
    window.open(link.href, "_blank");
  }
}
