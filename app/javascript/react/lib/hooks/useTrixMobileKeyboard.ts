import { useEffect, RefObject } from "react";
import type { TrixEditorElement } from "../types/trix";
import { isMobileDevice } from "../utils/browser_detection";
import { scrollBehavior } from "../utils/reducedMotion";

export interface UseTrixMobileKeyboardOptions {
  editorRef: RefObject<TrixEditorElement | null>;
  enabled?: boolean;
}

/**
 * Hook to handle mobile keyboard positioning for Trix editor.
 * Scrolls the editor into view above the keyboard when focused on mobile devices.
 */
export const useTrixMobileKeyboard = (
  options: UseTrixMobileKeyboardOptions
): void => {
  const { editorRef, enabled = true } = options;

  useEffect(() => {
    if (!enabled) return;

    const editor = editorRef.current;
    if (!editor) return;

    // Check if we're on a mobile device
    if (!isMobileDevice()) return;

    const handleFocus = () => {
      // Wait a brief moment for the keyboard to begin opening
      setTimeout(() => {
        if (editor) {
          editor.scrollIntoView({
            behavior: scrollBehavior(),
            block: "center",
          });
        }
      }, 300);
    };

    editor.addEventListener("focus", handleFocus, true);
    editor.addEventListener("click", handleFocus, true);

    return () => {
      editor.removeEventListener("focus", handleFocus, true);
      editor.removeEventListener("click", handleFocus, true);
    };
  }, [editorRef, enabled]);
};
