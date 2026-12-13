import { useEffect } from "react";
import type { RefObject } from "react";
import type { TrixEditorElement } from "../types/trix";
import { attachMarkdownShortcutListener } from "../utils/trixMarkdownShortcuts";

export interface UseTrixMarkdownShortcutsOptions {
  editorRef: RefObject<TrixEditorElement | null>;
  disabled?: boolean;
}

/**
 * "```", "1. ", "* " and "- " at the start of a line start a code block or
 * list. Attached on mount, not with the toolbar setup (which waits for
 * trix-initialize plus 50 ms), so the first keystrokes count too.
 */
export const useTrixMarkdownShortcuts = (
  options: UseTrixMarkdownShortcutsOptions
) => {
  const { editorRef, disabled = false } = options;

  useEffect(() => {
    const editorElement = editorRef.current;
    if (!editorElement || disabled) return;
    return attachMarkdownShortcutListener(editorElement);
  }, [editorRef, disabled]);
};
