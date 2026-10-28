import { useEffect, useRef, useCallback } from "react";
import type { TrixEditorElement } from "../types/trix";

export interface UseTrixEditorOptions {
  containerRef: React.RefObject<HTMLDivElement | null>;
  enabled?: boolean;
  onReady?: (editor: TrixEditorElement) => void;
  initialContent?: string;
  autoFocus?: boolean;
}

export interface UseTrixEditorReturn {
  editorRef: React.RefObject<HTMLElement | null>;
  getEditor: () => TrixEditorElement | null;
  clearEditor: () => void;
  focusEditor: () => void;
  loadContent: (content: string) => void;
}

export const useTrixEditor = (
  options: UseTrixEditorOptions
): UseTrixEditorReturn => {
  const {
    containerRef,
    enabled = true,
    onReady,
    initialContent,
    autoFocus,
  } = options;
  const editorRef = useRef<HTMLElement>(null);

  const getEditor = useCallback((): TrixEditorElement | null => {
    if (!containerRef.current) return null;
    const editor = containerRef.current.querySelector(
      "trix-editor"
    ) as TrixEditorElement | null;
    return editor;
  }, [containerRef]);

  const clearEditor = useCallback(() => {
    const editor = getEditor();
    if (editor?.editor) {
      editor.editor.loadHTML("");
    }
  }, [getEditor]);

  const focusEditor = useCallback(() => {
    const editor = getEditor();
    if (editor?.editor) {
      requestAnimationFrame(() => {
        try {
          editor.focus();
          const doc = editor.editor?.getDocument();
          const length =
            typeof doc?.getLength === "function" ? doc.getLength() : 0;
          // The length counts Trix's trailing newline; a range past the
          // text leaves the caret where it was
          const end = Math.max(length - 1, 0);
          editor.editor?.setSelectedRange([end, end]);
        } catch (_) {
          // Ignore focus errors
        }
      });
    }
  }, [getEditor]);

  const loadedContentRef = useRef<string | null>(null);

  const loadContent = useCallback(
    (content: string) => {
      const editor = getEditor();
      if (editor?.editor) {
        // Both TrixEditor and the readiness check below load the initial
        // content. Loading it again would put the caret back at the start,
        // and lose anything typed, after focusEditor moved it to the end
        if (loadedContentRef.current === content) return;
        try {
          editor.editor.loadHTML(content);
          loadedContentRef.current = content;
          if (autoFocus) {
            setTimeout(() => focusEditor(), 50);
          }
        } catch (error) {
          console.error("Error loading content into Trix:", error);
        }
      }
    },
    [getEditor, autoFocus, focusEditor]
  );

  // Wait for Trix to initialize the editor and toolbar, then signal readiness
  useEffect(() => {
    if (!enabled || !containerRef.current) return;

    const ensureControllersConnected = () => {
      const trixEditor = getEditor();
      if (!trixEditor) return;

      const checkReady = () => {
        const toolbar = trixEditor.previousElementSibling;
        const isReady =
          trixEditor.editor && toolbar && toolbar.tagName === "TRIX-TOOLBAR";

        if (isReady) {
          // Update editor ref
          editorRef.current = trixEditor;
          // Load initial content if provided
          if (initialContent) {
            loadContent(initialContent);
          } else if (autoFocus) {
            focusEditor();
          }
          // Call onReady callback
          onReady?.(trixEditor);
        } else {
          setTimeout(checkReady, 50);
        }
      };

      if (trixEditor.editor) {
        checkReady();
      } else {
        trixEditor.addEventListener(
          "trix-initialize",
          () => {
            setTimeout(checkReady, 100);
          },
          { once: true }
        );
      }
    };

    const timeoutId = setTimeout(ensureControllersConnected, 100);
    return () => clearTimeout(timeoutId);
  }, [
    enabled,
    containerRef,
    getEditor,
    initialContent,
    autoFocus,
    onReady,
    loadContent,
    focusEditor,
  ]);

  // Set editor ref when it's available
  useEffect(() => {
    if (containerRef.current) {
      const trixEditor = containerRef.current.querySelector("trix-editor");
      if (trixEditor) {
        editorRef.current = trixEditor as HTMLElement;
      }
    }
  }, [containerRef]);

  return {
    editorRef,
    getEditor,
    clearEditor,
    focusEditor,
    loadContent,
  };
};
