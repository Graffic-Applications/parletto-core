import { useEffect, useRef } from "react";
import type { RefObject } from "react";
import type { TrixEditor, TrixEditorElement } from "../types/trix";
import { handleShiftEnterInList } from "../utils/trixListHandler";
import { leaveBlock, shouldLeaveBlock } from "../utils/trixQuoteExit";
import { isMobileDevice } from "../utils/browser_detection";
import { findToolbar } from "../utils/trixToolbarIcons";
import { captureLinkInfo, showLinkPopover } from "../utils/trixLinkPopover";

/**
 * Slack's formatting keys, Cmd or Ctrl+Shift and the key, by `event.code` so
 * they work where Shift+7 is a symbol. Bold, italic and Cmd/Ctrl+K are Trix's.
 */
const FORMAT_SHORTCUTS: Record<string, string> = {
  KeyX: "strike",
  // `code` inside a line; Trix's "code" is the block
  KeyC: "inlineCode",
  Digit8: "bullet",
  Digit7: "number",
  Digit9: "quote",
};

/** True if the character right before the caret at `position` is inline code. */
const inlineCodeBefore = (editor: TrixEditor, position: number): boolean =>
  position > 0 &&
  Boolean(
    editor.getDocument().getCommonAttributesAtRange?.([position - 1, position])
      ?.inlineCode
  );

/** Cmd+Shift on macOS, Ctrl+Shift elsewhere; both are accepted everywhere. */
const isFormatCombo = (event: KeyboardEvent): boolean =>
  (event.metaKey || event.ctrlKey) && event.shiftKey && !event.altKey;

/**
 * Slack's code block key, Cmd+Option+Shift+C or Ctrl+Alt+Shift+C. Ctrl+Alt
 * is AltGr off macOS, where AltGr+Shift+C types a letter on some layouts
 * (Ć in Polish), so with Ctrl the key must still type "c".
 */
const isCodeBlockCombo = (event: KeyboardEvent): boolean =>
  event.code === "KeyC" &&
  event.shiftKey &&
  event.altKey &&
  (event.metaKey || (event.ctrlKey && event.key.toLowerCase() === "c"));

export interface UseTrixShortcutsOptions {
  editorRef: RefObject<TrixEditorElement | null>;
  onSubmit?: () => void;
  /** If true, suppress Enter submit while autocomplete is open. */
  isAutocompleteOpen?: boolean;
  /** If true, disable all shortcuts. */
  disabled?: boolean;
  /** Cmd/Ctrl+U: opens the attach button's file chooser, as Slack's. */
  onAttachFiles?: () => void;
}

export const useTrixShortcuts = (options: UseTrixShortcutsOptions) => {
  const {
    editorRef,
    onSubmit,
    isAutocompleteOpen = false,
    disabled = false,
    onAttachFiles,
  } = options;
  // Where Cmd/Ctrl+Shift+C turned inline code on at a caret, while it stays
  // on for what is typed next, as in Slack (PCORE-946). A ref, so the effect
  // re-running (the @ list opening) doesn't end it.
  const codeTypingFromRef = useRef<number | null>(null);

  useEffect(() => {
    const editorElement = editorRef.current as unknown as
      | (TrixEditorElement & HTMLElement)
      | null;
    if (!editorElement) return;

    // Whether the caret is still in Cmd/Ctrl+Shift+C's code typing: where it
    // was turned on, or right after the code typed since
    const codeTypingAt = (trixEditor: TrixEditor): boolean => {
      const from = codeTypingFromRef.current;
      if (from === null) return false;
      const [start, end] = trixEditor.getSelectedRange();
      return (
        start === end && (start === from || inlineCodeBefore(trixEditor, start))
      );
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (disabled) return;

      if (isCodeBlockCombo(event) && editorElement.editor) {
        const trixEditor = editorElement.editor;
        event.preventDefault();
        if (trixEditor.attributeIsActive?.("code")) {
          trixEditor.deactivateAttribute?.("code");
        } else {
          trixEditor.activateAttribute?.("code");
        }
        return;
      }

      if (isFormatCombo(event)) {
        const trixEditor = editorElement.editor;
        const attribute = FORMAT_SHORTCUTS[event.code];
        if (trixEditor && attribute) {
          event.preventDefault();
          // Trix may already have taken inline code off the caret between
          // keys, so the mode, not the attribute, says whether this ends it
          if (attribute === "inlineCode" && codeTypingFromRef.current !== null) {
            const typingCode = codeTypingAt(trixEditor);
            codeTypingFromRef.current = null;
            if (typingCode) {
              trixEditor.deactivateAttribute?.(attribute);
              return;
            }
          }
          if (trixEditor.attributeIsActive?.(attribute)) {
            if (attribute === "inlineCode") codeTypingFromRef.current = null;
            trixEditor.deactivateAttribute?.(attribute);
          } else {
            if (attribute === "inlineCode") {
              const [start, end] = trixEditor.getSelectedRange();
              codeTypingFromRef.current = start === end ? start : null;
            }
            trixEditor.activateAttribute?.(attribute);
          }
          return;
        }
        if (event.code === "KeyU") {
          // The toolbar's link button opens the same popover
          const toolbar = findToolbar(editorElement);
          const button = toolbar?.querySelector<HTMLElement>(
            "[data-trix-attribute='href']"
          );
          if (toolbar && button) {
            event.preventDefault();
            showLinkPopover(
              editorElement,
              button,
              toolbar,
              captureLinkInfo(editorElement)
            );
          }
          return;
        }
      }

      // Without Shift, U uploads a file; this also keeps Chrome's Ctrl+U
      // (view source) from opening
      if (
        event.code === "KeyU" &&
        (event.metaKey || event.ctrlKey) &&
        !event.shiftKey &&
        !event.altKey &&
        onAttachFiles
      ) {
        event.preventDefault();
        onAttachFiles();
        return;
      }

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
      if (disabled) return;
      const trixEditor = editorElement.editor;
      if ((event as InputEvent).inputType === "insertText") {
        codeTypedCharacter(event as InputEvent);
        return;
      }
      if (!event.cancelable) return;
      if ((event as InputEvent).inputType !== "deleteContentBackward") return;
      if (trixEditor && shouldLeaveBlock(trixEditor, "backspace")) {
        event.preventDefault();
        leaveBlock(trixEditor);
      }
    };

    // Inline code isn't inheritable (a `code` span ends at its closing
    // backtick), so Trix takes it off the caret after each typed character,
    // sometimes again after the selection-change below (PCORE-966). While
    // Cmd/Ctrl+Shift+C has it on, each typed character gets it on
    // beforeinput, just before Trix inserts it, as long as the caret is where
    // it was turned on or right after the code typed since; anywhere else,
    // it's off. Not while composing (IME, Gboard): those go by the
    // selection-change fallback.
    const codeTypedCharacter = (event: InputEvent) => {
      const trixEditor = editorElement.editor;
      if (codeTypingFromRef.current === null || !trixEditor) return;
      if (event.isComposing) return;
      if (!codeTypingAt(trixEditor)) {
        codeTypingFromRef.current = null;
      } else if (!trixEditor.attributeIsActive?.("inlineCode")) {
        trixEditor.activateAttribute?.("inlineCode");
      }
    };

    // Puts it back on the caret between keys too, so the toolbar shows it
    const onSelectionChange = () => {
      const trixEditor = editorElement.editor;
      if (codeTypingFromRef.current === null || !trixEditor) return;
      if (trixEditor.attributeIsActive?.("inlineCode")) return;
      if (codeTypingAt(trixEditor)) {
        trixEditor.activateAttribute?.("inlineCode");
      } else {
        codeTypingFromRef.current = null;
      }
    };

    editorElement.addEventListener("keydown", onKeyDown);
    editorElement.addEventListener("beforeinput", onBeforeInput, true);
    editorElement.addEventListener("trix-selection-change", onSelectionChange);
    return () => {
      editorElement.removeEventListener("keydown", onKeyDown);
      editorElement.removeEventListener("beforeinput", onBeforeInput, true);
      editorElement.removeEventListener(
        "trix-selection-change",
        onSelectionChange
      );
    };
  }, [editorRef, onSubmit, isAutocompleteOpen, disabled, onAttachFiles]);
};
