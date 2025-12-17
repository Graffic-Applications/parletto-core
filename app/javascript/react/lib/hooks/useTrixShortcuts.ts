import { useEffect } from "react";
import type { RefObject } from "react";
import type { TrixEditorElement } from "../types/trix";
import { handleShiftEnterInList } from "../utils/trixListHandler";

export interface UseTrixShortcutsOptions {
  editorRef: RefObject<TrixEditorElement | null>;
  onSubmit?: () => void;
  /** If true, suppress Enter submit while autocomplete is open. */
  isAutocompleteOpen?: boolean;
  /** If true, disable all shortcuts. */
  disabled?: boolean;
}

export const useTrixShortcuts = (options: UseTrixShortcutsOptions) => {
  const {
    editorRef,
    onSubmit,
    isAutocompleteOpen = false,
    disabled = false,
  } = options;

  useEffect(() => {
    const editorElement = editorRef.current as unknown as
      | (TrixEditorElement & HTMLElement)
      | null;
    if (!editorElement) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (disabled) return;

      if (event.key === "Enter" && !event.shiftKey) {
        // Don't submit if mention autocomplete dropdown is open
        const autocompleteActive =
          isAutocompleteOpen ||
          editorElement.hasAttribute("data-autocomplete-active");
        if (autocompleteActive) {
          return;
        }

        if (onSubmit) {
          event.preventDefault();
          onSubmit();
        }
      } else if (event.key === "Enter" && event.shiftKey) {
        // Shift+Enter: let list handler decide whether to insert new list item
        const trixEditor = (editorElement as any).editor;
        if (trixEditor) {
          const handled = handleShiftEnterInList(trixEditor);
          if (handled) {
            event.preventDefault();
          }
        }
      }
    };

    editorElement.addEventListener("keydown", onKeyDown);
    return () => {
      editorElement.removeEventListener("keydown", onKeyDown);
    };
  }, [editorRef, onSubmit, isAutocompleteOpen, disabled]);
};
