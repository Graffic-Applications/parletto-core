import { useCallback, useEffect, useRef } from "react";
import type { TrixEditorElement } from "../types/trix";
import { focusPopsKeyboard } from "../utils/browser_detection";
import {
  DraftsChangedDetail,
  DRAFTS_CHANGED_EVENT,
  readDraft,
  writeDraft,
} from "../utils/drafts";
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
 * localStorage under `key`. Saves are debounced, flushed when the editor
 * loses focus, the page is hidden or the key changes, and the saved draft is
 * loaded back into the editor on mount. Pass a null key to disable. A thread
 * draft passes its `channelId`, so the Drafts page can open the thread.
 *
 * A draft from another device (useDraftSync) replaces the editor's text only
 * when that can't lose typing: the editor is empty, unfocused, or holds just
 * what was last saved or loaded.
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
  // The draft as last saved or loaded, null when unknown; a save of the same
  // text is skipped, so loading a draft doesn't send it straight back
  const baselineRef = useRef<string | null>(null);
  // Set while this hook loads a draft into the editor
  const loadingRef = useRef(false);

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
    const html = serializeDraft(editorHtml(editor));
    if (html === baselineRef.current) return;
    baselineRef.current = html;
    writeDraft(currentKey, html, channelIdRef.current);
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
    baselineRef.current = null;

    const load = (html: string) => {
      const trix = editor.editor;
      if (!trix) return;
      loadingRef.current = true;
      try {
        trix.loadHTML(html);
      } finally {
        loadingRef.current = false;
      }
      baselineRef.current = serializeDraft(editorHtml(editor));
    };

    const caretToEnd = () => {
      const trix = editor.editor;
      if (!trix) return;
      const length = trix.getDocument().getLength?.() ?? 0;
      // The length counts Trix's trailing newline; a range past the
      // text leaves the caret where it was
      const end = Math.max(length - 1, 0);
      // Setting the range focuses the editor, and the browser puts the
      // caret of a newly focused editor at the start; focusing first
      // keeps the range
      editor.focus();
      trix.setSelectedRange([end, end]);
    };

    const restore = () => {
      const trix = editor.editor;
      if (!trix) return;
      const draft = readDraft(key);
      const isEmpty = trix.getDocument().toString().trim() === "";
      if (draft && (isEmpty || switching)) {
        load(draft);
        // Not on phones, where focus pops the keyboard over the messages
        if (focusPopsKeyboard()) return;
        caretToEnd();
      } else if (switching) {
        load("");
      } else if (isEmpty) {
        baselineRef.current = "";
      }
    };

    // Another device saved or removed this draft
    const onDraftsChanged = (event: Event) => {
      const detail = (event as CustomEvent<DraftsChangedDetail | undefined>)
        .detail;
      if (!detail?.remote || detail.key !== key || !editor.editor) return;
      // Typing that isn't saved yet
      if (timerRef.current) return;
      const current = serializeDraft(editorHtml(editor));
      const focused = document.activeElement === editor;
      if (focused && current !== "" && current !== baselineRef.current) return;
      const draft = readDraft(key) ?? "";
      if (draft === current) {
        baselineRef.current = current;
        return;
      }
      load(draft);
      if (focused) caretToEnd();
    };

    if (editor.editor) {
      restore();
    } else {
      editor.addEventListener("trix-initialize", restore, { once: true });
    }

    const onChange = () => {
      if (loadingRef.current) return;
      cancelPendingSave();
      timerRef.current = setTimeout(saveNow, DRAFT_SAVE_DELAY_MS);
    };
    const flush = () => {
      if (timerRef.current) saveNow();
    };
    // Focus moving to the phone send button (Tab; a tap keeps it in the
    // editor since PCORE-745): what is being sent is no draft, and saving it
    // would race the send (PCORE-716)
    const onBlur = (event: FocusEvent) => {
      const to = event.relatedTarget;
      if (to instanceof Element && to.closest("[data-trix-send-button]")) {
        return;
      }
      flush();
    };

    editor.addEventListener("trix-change", onChange);
    editor.addEventListener("blur", onBlur);
    window.addEventListener("pagehide", flush);
    window.addEventListener(DRAFTS_CHANGED_EVENT, onDraftsChanged);

    return () => {
      editor.removeEventListener("trix-initialize", restore);
      editor.removeEventListener("trix-change", onChange);
      editor.removeEventListener("blur", onBlur);
      window.removeEventListener("pagehide", flush);
      window.removeEventListener(DRAFTS_CHANGED_EVENT, onDraftsChanged);
      // Write out any pending change under the key it was typed for.
      if (timerRef.current) saveNow();
    };
  }, [key, channelId, containerRef, cancelPendingSave, saveNow]);

  return { clearDraft: saveNow };
}
