import { Controller } from "@hotwired/stimulus";
import { LinkHandler } from "utils/link_handler";
import { IconReplacer } from "utils/icon_replacer";
import { ToolbarManager } from "utils/toolbar_manager";

export default class extends Controller {
  static targets = ["editor", "sendButtonTemplate"];

  connect() {
    this.linkHandler = new LinkHandler(this);
    this.iconReplacer = new IconReplacer();
    this.toolbarManager = new ToolbarManager(this);

    this.findAndReplaceIcons();
    this.linkHandler.setupPasteHandler();
  }

  findAndReplaceIcons() {
    const editor = this.toolbarManager.getEditor();
    if (!editor) {
      setTimeout(() => this.findAndReplaceIcons(), 100);
      return;
    }

    this.toolbarManager.waitForToolbar(editor, (toolbar) => {
      this.replaceIconsInToolbar(toolbar);
    });
  }

  replaceIconsInToolbar(toolbar) {
    this.iconReplacer.replaceIconsInToolbar(toolbar, this.linkHandler);
    this.toolbarManager.removeUnwantedButtons(toolbar);
    this.toolbarManager.hideDefaultLinkDialog(toolbar);
    this.toolbarManager.addSendButtonToToolbar(toolbar);
  }
}
