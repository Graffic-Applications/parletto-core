import { useEffect } from "react";
import type { RefObject } from "react";
import type { TrixEditorElement } from "../types/trix";
import { handleShiftEnterInList } from "../utils/trixListHandler";
import { leaveBlock, shouldLeaveBlock } from "../utils/trixQuoteExit";
import { isMobileDevice } from "../utils/browser_detection";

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
        // On mobile, Enter should add a newline instead of submitting
        // The send button in the toolbar handles submission on mobile
        if (isMobileDevice()) {
          return; // Let Trix handle Enter normally (insert newline)
        }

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
        // Shift+Enter: on an empty line of a quote or code block, leave the
        // block; otherwise let list handler decide whether to insert new
        // list item
        const trixEditor = editorElement.editor;
        if (trixEditor) {
          if (shouldLeaveBlock(trixEditor, "lineBreak")) {
            event.preventDefault();
            leaveBlock(trixEditor);
            return;
          }
          const handled = handleShiftEnterInList(trixEditor);
          if (handled) {
            event.preventDefault();
          }
        }
      }
    };

    // Backspace on an empty line of a quote or code block takes just that
    // line out of the block rather than joining it to the line above. On
    // beforeinput, since phone keyboards often send keydown "Unidentified";
    // in the capture pass, so Trix deletes nothing. (A phone's Enter needs
    // nothing: it is Trix's own Return, which already leaves the block on an
    // empty line, like Shift+Enter here.)
    const onBeforeInput = (event: Event) => {
      if (disabled || !event.cancelable) return;
      if ((event as InputEvent).inputType !== "deleteContentBackward") return;
      const trixEditor = editorElement.editor;
      if (trixEditor && shouldLeaveBlock(trixEditor, "backspace")) {
        event.preventDefault();
        leaveBlock(trixEditor);
      }
    };

    editorElement.addEventListener("keydown", onKeyDown);
    editorElement.addEventListener("beforeinput", onBeforeInput, true);
    return () => {
      editorElement.removeEventListener("keydown", onKeyDown);
      editorElement.removeEventListener("beforeinput", onBeforeInput, true);
    };
  }, [editorRef, onSubmit, isAutocompleteOpen, disabled]);
};
