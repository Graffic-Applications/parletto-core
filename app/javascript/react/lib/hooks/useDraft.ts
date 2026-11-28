import { useCallback, useEffect, useRef } from "react";
import type { TrixEditorElement } from "../types/trix";
import { isMobileDevice } from "../utils/browser_detection";
import { readDraft, writeDraft } from "../utils/drafts";
import { parseHtmlInert } from "../utils/inertHtml";

export const DRAFT_SAVE_DELAY_MS = 1000;

export { draftKey, readDraft, writeDraft } from "../utils/drafts";
export type { DraftScope } from "../utils/drafts";

/**
 * Reduce the editor HTML to what a draft keeps: text and formatting only.
 * Attachments are dropped (an upload that never finished can't be restored,
 * see GH #12), and an editor holding no text yields "".
 */
export function serializeDraft(html: string): string {
  const wrapper = parseHtmlInert(html);
  wrapper
    .querySelectorAll("figure[data-trix-attachment]")
    .forEach((figure) => figure.remove());
  const text = (wrapper.textContent ?? "").replace(/\u00a0/g, " ").trim();
  return text ? wrapper.innerHTML : "";
}

const editorHtml = (editor: TrixEditorElement): string =>
  editor.value ?? editor.innerHTML ?? "";

export interface UseDraftReturn {
  /**
   * Call after a successful send: drops any pending save and syncs the draft
   * to the editor as it is now (normally empty, so the draft is removed).
   */
  clearDraft: () => void;
}

/**
 * Autosave the unsent content of the Trix editor inside `containerRef` to
 * localStorage under `key`. Saves are debounced, flushed when the page is
 * hidden or the key changes, and the saved draft is loaded back into the
 * editor on mount. Pass a null key to disable. A thread draft passes its
 * `channelId`, so the Drafts page can open the thread.
 */
export function useDraft(
  key: string | null,
  containerRef: React.RefObject<HTMLElement | null>,
  channelId?: number
): UseDraftReturn {
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const editorRef = useRef<TrixEditorElement | null>(null);
  const keyRef = useRef<string | null>(null);
  // Set with the key, so a save on leaving keeps the pair it was typed for
  const channelIdRef = useRef<number | undefined>(undefined);

  const cancelPendingSave = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const saveNow = useCallback(() => {
    cancelPendingSave();
    const editor = editorRef.current;
    const currentKey = keyRef.current;
    if (!editor || !currentKey) return;
    writeDraft(
      currentKey,
      serializeDraft(editorHtml(editor)),
      channelIdRef.current
    );
  }, [cancelPendingSave]);

  useEffect(() => {
    const editor = containerRef.current?.querySelector(
      "trix-editor"
    ) as TrixEditorElement | null;
    if (!key || !editor) return;

    // The same editor moving to another channel/thread swaps in that draft
    // instead of carrying the previous conversation's text along.
    const switching = editorRef.current === editor;
    editorRef.current = editor;
    keyRef.current = key;
    channelIdRef.current = channelId;

    const restore = () => {
      const trix = editor.editor;
      if (!trix) return;
      const draft = readDraft(key);
      const isEmpty = trix.getDocument().toString().trim() === "";
      if (draft && (isEmpty || switching)) {
        trix.loadHTML(draft);
        // Not on phones, where focus pops the keyboard over the messages
        if (isMobileDevice()) return;
        const length = trix.getDocument().getLength?.() ?? 0;
        // The length counts Trix's trailing newline; a range past the
        // text leaves the caret where it was
        const end = Math.max(length - 1, 0);
        // Setting the range focuses the editor, and the browser puts the
        // caret of a newly focused editor at the start; focusing first
        // keeps the range
        editor.focus();
        trix.setSelectedRange([end, end]);
      } else if (switching) {
        trix.loadHTML("");
      }
    };

    if (editor.editor) {
      restore();
    } else {
      editor.addEventListener("trix-initialize", restore, { once: true });
    }

    const onChange = () => {
      cancelPendingSave();
      timerRef.current = setTimeout(saveNow, DRAFT_SAVE_DELAY_MS);
    };
    const onPageHide = () => {
      if (timerRef.current) saveNow();
    };

    editor.addEventListener("trix-change", onChange);
    window.addEventListener("pagehide", onPageHide);

    return () => {
      editor.removeEventListener("trix-initialize", restore);
      editor.removeEventListener("trix-change", onChange);
      window.removeEventListener("pagehide", onPageHide);
      // Write out any pending change under the key it was typed for.
      if (timerRef.current) saveNow();
    };
  }, [key, channelId, containerRef, cancelPendingSave, saveNow]);

  return { clearDraft: saveNow };
}
