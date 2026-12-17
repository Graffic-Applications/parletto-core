import { useEffect } from "react";
import type { TrixEditorElement } from "../types/trix";
import { SharedItems, sharedText, takeSharedItemsFor } from "../utils/sharedItems";

/** Put the shared text, then the shared files, into the editor. */
export function insertSharedItems(
  editor: TrixEditorElement,
  items: SharedItems
): void {
  const trix = editor.editor;
  if (!trix) return;
  const length = trix.getDocument().getLength?.() ?? 0;
  // After a restored draft; the length counts Trix's trailing newline
  if (length > 1) {
    trix.setSelectedRange([length - 1, length - 1]);
    trix.insertLineBreak();
  }

  const text = sharedText(items);
  if (text) trix.insertString(text);

  const attachmentCtor = window.Trix?.Attachment;
  if (!attachmentCtor) return;
  items.files.forEach((file, index) => {
    if (!file.url || !file.sgid) return;
    if (text || index > 0) trix.insertLineBreak();
    // The attributes the composer's own upload sets (useTrixFileUpload),
    // with a url, so the upload interception leaves it alone
    trix.insertAttachment(
      new attachmentCtor({
        sgid: file.sgid,
        url: file.url,
        href: file.url,
        contentType: file.content_type,
        filename: file.filename,
        filesize: file.byte_size,
        "data-trix-blob-id": file.blob_id,
      })
    );
  });
}

/**
 * The items picked on the "Share to…" screen for this conversation go into
 * its composer once, unsent. Call after useDraft, so a restored draft is in
 * first. The editor isn't focused here: useFocusComposerOnOpen decides that
 * (never on phones).
 */
export function useSharedItemsInComposer(
  formRef: React.RefObject<HTMLElement | null>,
  channelId: number,
  enabled: boolean
): void {
  useEffect(() => {
    if (!enabled) return;
    const editor =
      formRef.current?.querySelector<TrixEditorElement>("trix-editor");
    if (!editor) return;

    const insert = () => {
      const items = takeSharedItemsFor(channelId);
      if (items) insertSharedItems(editor, items);
    };
    if (editor.editor) {
      insert();
      return;
    }
    editor.addEventListener("trix-initialize", insert, { once: true });
    return () => editor.removeEventListener("trix-initialize", insert);
  }, [formRef, channelId, enabled]);
}
