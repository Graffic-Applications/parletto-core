import type { Message } from "../../types";
import type { TrixEditorElement } from "../types/trix";

/**
 * Whether `userId` may edit `message`: the same rule the message options
 * sheet and context menu use (your own message, not a poll, not deleted).
 */
export function canEditMessage(
  message: Message,
  userId: number | undefined
): boolean {
  return (
    userId !== undefined &&
    message.user_id === userId &&
    !message.poll &&
    !message.deleted
  );
}

/** The newest message in `messages` (oldest first) that `userId` can edit. */
export function findLastEditableMessage<T extends Message>(
  messages: T[],
  userId: number | undefined
): T | undefined {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (canEditMessage(messages[i], userId)) return messages[i];
  }
  return undefined;
}

/**
 * True when the composer holds no text and no attachments. A restored draft
 * is loaded into the editor, so it counts as content here.
 */
export function isComposerEmpty(editorEl: TrixEditorElement): boolean {
  const doc = editorEl.editor?.getDocument();
  if (!doc) return false;
  if ((doc.getAttachments?.() ?? []).length > 0) return false;
  return doc.toString().trim() === "";
}

/**
 * Whether a keydown in the composer should start editing the user's last
 * message: a plain ArrowUp in an empty editor, with no mention list open.
 */
export function shouldEditLastOnKey(
  event: KeyboardEvent,
  editorEl: TrixEditorElement
): boolean {
  if (event.key !== "ArrowUp") return false;
  if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) {
    return false;
  }
  if (event.isComposing || event.defaultPrevented) return false;
  if (editorEl.hasAttribute("data-autocomplete-active")) return false;
  return isComposerEmpty(editorEl);
}
