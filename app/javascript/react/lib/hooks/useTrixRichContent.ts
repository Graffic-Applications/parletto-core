import { useEffect } from "react";
import type { RefObject } from "react";
import type { TrixEditorElement } from "../types/trix";
import { attachRichContentListener } from "../utils/trixRichContent";
import { attachPlainTextPasteListener } from "../utils/trixPlainTextPaste";

export interface UseTrixRichContentOptions {
  editorRef: RefObject<TrixEditorElement | null>;
  disabled?: boolean;
}

/**
 * GIFs, stickers and other images from the keyboard, a paste or a drop go in
 * as attachments, which useTrixFileUpload uploads. Attached on mount, before
 * the toolbar's paste listener, so it sees them first. Ctrl/Cmd+Shift+V
 * pastes text only (trixPlainTextPaste), after the images are taken.
 */
export const useTrixRichContent = (options: UseTrixRichContentOptions) => {
  const { editorRef, disabled = false } = options;

  useEffect(() => {
    const editorElement = editorRef.current;
    if (!editorElement || disabled) return;
    const detachRichContent = attachRichContentListener(editorElement);
    const detachPlainTextPaste = attachPlainTextPasteListener(editorElement);
    return () => {
      detachRichContent();
      detachPlainTextPaste();
    };
  }, [editorRef, disabled]);
};
