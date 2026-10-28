import { useCallback, useEffect, useRef } from "react";
import type { TrixEditorElement } from "../types/trix";

export const DRAFT_SAVE_DELAY_MS = 1000;

export type DraftScope = "channel" | "thread";

/** localStorage key for a composer draft, e.g. `draft:3:channel:42`. */
export function draftKey(
  organizationId: number,
  scope: DraftScope,
  id: number
): string {
  return `draft:${organizationId}:${scope}:${id}`;
}

export function readDraft(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

/**
 * Store `html` under `key`, or remove the key when there is nothing left to
 * keep. Storage failures (private mode, quota) are ignored: drafts are a
 * convenience, never a reason to break the composer.
 */
export function writeDraft(key: string, html: string): void {
  try {
    if (html) {
      window.localStorage.setItem(key, html);
    } else {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage errors
  }
}

/**
 * Reduce the editor HTML to what a draft keeps: text and formatting only.
 * Attachments are dropped (an upload that never finished can't be restored,
 * see GH #12), and an editor holding no text yields "".
 */
export function serializeDraft(html: string): string {
  const wrapper = document.createElement("div");
  wrapper.innerHTML = html;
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
 * editor on mount. Pass a null key to disable.
 */
export function useDraft(
  key: string | null,
  containerRef: React.RefObject<HTMLElement | null>
): UseDraftReturn {
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const editorRef = useRef<TrixEditorElement | null>(null);
  const keyRef = useRef<string | null>(null);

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
    writeDraft(currentKey, serializeDraft(editorHtml(editor)));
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

    const restore = () => {
      const trix = editor.editor;
      if (!trix) return;
      const draft = readDraft(key);
      const isEmpty = trix.getDocument().toString().trim() === "";
      if (draft && (isEmpty || switching)) {
        trix.loadHTML(draft);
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
  }, [key, containerRef, cancelPendingSave, saveNow]);

  return { clearDraft: saveNow };
}
