import { TrixEditorBase } from "utils/trix_editor_base";

export class ToolbarManager extends TrixEditorBase {
  constructor(controller) {
    super(controller);
  }

  findToolbar(editor) {
    let toolbar = editor.previousElementSibling;
    if (!toolbar || toolbar.tagName !== "TRIX-TOOLBAR") {
      toolbar = editor.parentElement?.querySelector("trix-toolbar");
    }
    return toolbar;
  }

  waitForToolbar(editor, callback) {
    const toolbar = this.findToolbar(editor);
    if (toolbar) {
      callback(toolbar);
    } else {
      if (editor.editor) {
        setTimeout(() => this.waitForToolbar(editor, callback), 50);
      } else {
        editor.addEventListener(
          "trix-initialize",
          () => {
            setTimeout(() => this.waitForToolbar(editor, callback), 50);
          },
          { once: true }
        );
      }
    }
  }

  removeUnwantedButtons(toolbar) {
    const buttonsToRemove = [
      ".trix-button--icon-heading-1",
      ".trix-button--icon-heading-2",
      ".trix-button--icon-quote",
      ".trix-button--icon-decrease-nesting-level",
      ".trix-button--icon-increase-nesting-level",
      ".trix-button--icon-undo",
      ".trix-button--icon-redo",
    ];

    buttonsToRemove.forEach((selector) => {
      const buttons = toolbar.querySelectorAll(selector);
      buttons.forEach((button) => {
        button.remove();
      });
    });

    const allButtons = toolbar.querySelectorAll(".trix-button");
    allButtons.forEach((button) => {
      const action = button.getAttribute("data-trix-action");
      const attribute = button.getAttribute("data-trix-attribute");

      if (action && action.includes("heading")) {
        button.remove();
      }

      if (attribute && attribute.startsWith("heading")) {
        button.remove();
      }
    });
  }

  hideDefaultLinkDialog(toolbar) {
    const linkDialog = toolbar.querySelector(".trix-dialog--link");
    if (linkDialog) {
      linkDialog.style.display = "none";
    }

    const linkInputs = toolbar.querySelectorAll(
      'input[type="url"], input[name*="link"], input[data-trix-input]'
    );
    linkInputs.forEach((input) => {
      if (input.closest(".trix-dialog")) {
        input.closest(".trix-dialog").style.display = "none";
      }
    });
  }

  addSendButtonToToolbar(toolbar) {
    if (toolbar.querySelector("[data-trix-send-button]")) {
      return;
    }

    const buttonRow = toolbar.querySelector(".trix-button-row");
    if (!buttonRow) {
      return;
    }

    if (this.controller.hasSendButtonTemplateTarget) {
      const sendButton =
        this.controller.sendButtonTemplateTarget.content.cloneNode(true);
      const buttonElement = sendButton.querySelector("button");

      if (buttonElement) {
        buttonElement.setAttribute("data-trix-send-button", "true");
        buttonRow.appendChild(buttonElement);
      }
    }
  }
}
