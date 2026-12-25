import { useEffect, useState } from "react";
import type { RefObject } from "react";
import type { TrixEditorElement } from "../types/trix";
import {
  findToolbar,
  replaceIconsInToolbar,
  removeUnwantedButtons,
  placeAttachButtonAfterLink,
  hideDefaultLinkDialog,
  injectSendButton,
  insertActionsSlot,
  insertEmojiButton,
  syncToolbarButtonStates,
} from "../utils/trixToolbarIcons";
import {
  captureLinkInfo,
  showLinkPopover,
} from "../utils/trixLinkPopover";
import { setupFormatMenu } from "../utils/trixFormatMenu";
import { attachAutoLinkListener } from "../utils/trixAutoLink";
import { attachPasteListener } from "../utils/trixPasteHandler";

export interface UseTrixToolbarOptions {
  editorRef: RefObject<TrixEditorElement | null>;
  /**
   * Optional selector for a <template> element that contains
   * a send button to inject into the toolbar.
   * Defaults to '[data-trix-send-button-template]'.
   */
  sendButtonTemplateSelector?: string;
  /**
   * Add a slot at the end of the button row for the composer's own actions,
   * returned once the toolbar is set up.
   */
  withActionsSlot?: boolean;
  /** Add the emoji picker button after link and attach */
  withEmojiButton?: boolean;
}

export const useTrixToolbar = (options: UseTrixToolbarOptions) => {
  const {
    editorRef,
    sendButtonTemplateSelector = "[data-trix-send-button-template]",
    withActionsSlot = false,
    withEmojiButton = false,
  } = options;
  const [actionsSlot, setActionsSlot] = useState<HTMLElement | null>(null);

  useEffect(() => {
    const editor = editorRef.current as HTMLElement | null;
    if (!editor) return;

    let cancelled = false;
    let teardownFormatMenu: (() => void) | null = null;
    let teardownButtonStates: (() => void) | null = null;

    const setupToolbar = () => {
      if (cancelled) return;
      const toolbar = findToolbar(editor);
      if (!toolbar) return;

      // Icons and toolbar cleanup
      replaceIconsInToolbar(toolbar, (button) => {
        // Link button callback - setup custom popover
        let preCaptured: { href: string | null; selectedText: string } | null =
          null;

        button.addEventListener(
          "mousedown",
          (event) => {
            // Trix answers Cmd/Ctrl+K with a plain synthetic "mousedown" on
            // this button and no click follows, so open the popover here
            if (!(event instanceof MouseEvent)) {
              showLinkPopover(editor, button, toolbar, captureLinkInfo(editor));
              return;
            }
            preCaptured = captureLinkInfo(editor);
          },
          true
        );

        button.addEventListener(
          "click",
          (event) => {
            event.preventDefault();
            event.stopPropagation();
            event.stopImmediatePropagation();
            const info =
              preCaptured && preCaptured.href
                ? preCaptured
                : captureLinkInfo(editor);
            showLinkPopover(editor, button, toolbar, info);
            preCaptured = null;
            return false;
          },
          true
        );

        button.addEventListener("trix-action-invoke", (event: Event) => {
          event.preventDefault();
          event.stopPropagation();
          const info = captureLinkInfo(editor);
          showLinkPopover(editor, button, toolbar, info);
        });
      });

      removeUnwantedButtons(toolbar);
      placeAttachButtonAfterLink(toolbar);
      // Before the format menu, which takes it in on a phone
      if (withEmojiButton) insertEmojiButton(toolbar);
      hideDefaultLinkDialog(toolbar);
      // On a phone: bold to the lists behind one "Aa" button
      if (typeof window.matchMedia === "function") {
        teardownFormatMenu = setupFormatMenu(toolbar);
      }
      // Names and aria-pressed for screen readers
      teardownButtonStates = syncToolbarButtonStates(toolbar);
      if (sendButtonTemplateSelector) {
        injectSendButton(editor, toolbar, sendButtonTemplateSelector);
      }
      if (withActionsSlot) {
        setActionsSlot(insertActionsSlot(toolbar));
      }

      // Link paste handler
      attachPasteListener(editor);
      attachAutoLinkListener(editor);
    };

    const onInit = () => {
      setTimeout(setupToolbar, 50);
    };
    const editorWithTrix = editor as unknown as { editor?: unknown };
    if (editorWithTrix && editorWithTrix.editor) {
      // Editor already initialized
      onInit();
    } else {
      editor.addEventListener("trix-initialize", onInit, { once: true });
    }

    // The other toolbar changes are tied to the editor's lifecycle; the
    // format menu listens to the window and document, so it is undone
    return () => {
      cancelled = true;
      editor.removeEventListener("trix-initialize", onInit as EventListener);
      teardownFormatMenu?.();
      teardownButtonStates?.();
    };
  }, [editorRef, sendButtonTemplateSelector, withActionsSlot, withEmojiButton]);

  return { actionsSlot };
};
