import { useEffect } from "react";
import type { RefObject } from "react";
import type { TrixEditorElement } from "../types/trix";
import { handleShiftEnterInList } from "../utils/trixListHandler";
import { leaveQuote, shouldLeaveQuote } from "../utils/trixQuoteExit";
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

        // Enter on an empty quoted line leaves the quote instead of sending
        const trixEditor = editorElement.editor;
        if (trixEditor && shouldLeaveQuote(trixEditor, "enter")) {
          event.preventDefault();
          leaveQuote(trixEditor);
          return;
        }

        if (onSubmit) {
          event.preventDefault();
          onSubmit();
        }
      } else if (event.key === "Enter" && event.shiftKey) {
        // Shift+Enter: on an empty quoted line, leave the quote; otherwise
        // let list handler decide whether to insert new list item
        const trixEditor = editorElement.editor;
        if (trixEditor) {
          if (shouldLeaveQuote(trixEditor, "enter")) {
            event.preventDefault();
            leaveQuote(trixEditor);
            return;
          }
          const handled = handleShiftEnterInList(trixEditor);
          if (handled) {
            event.preventDefault();
          }
        }
      }
    };

    // Backspace on an empty quoted line takes just that line out of the
    // quote rather than joining it to the line above. On beforeinput, since
    // phone keyboards often send keydown "Unidentified"; in the capture pass,
    // so Trix deletes nothing. (A phone's Enter needs nothing: it is Trix's
    // own Return, which already leaves a quote on an empty line.)
    const onBeforeInput = (event: Event) => {
      if (disabled || !event.cancelable) return;
      if ((event as InputEvent).inputType !== "deleteContentBackward") return;
      const trixEditor = editorElement.editor;
      if (trixEditor && shouldLeaveQuote(trixEditor, "backspace")) {
        event.preventDefault();
        leaveQuote(trixEditor);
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
