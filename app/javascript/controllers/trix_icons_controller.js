import { Controller } from "@hotwired/stimulus";

// Lucide icon SVG paths
const LUCIDE_ICONS = {
  bold: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 4h8a4 4 0 0 1 4 4 4 4 0 0 1-4 4H6z"/><path d="M6 12h9a4 4 0 0 1 4 4 4 4 0 0 1-4 4H6z"/></svg>`,
  italic: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="19" y1="4" x2="10" y2="4"/><line x1="14" y1="20" x2="5" y2="20"/><line x1="15" y1="4" x2="9" y2="20"/></svg>`,
  strikethrough: `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-strikethrough-icon lucide-strikethrough"><path d="M16 4H9a3 3 0 0 0-2.83 4"/><path d="M14 12a4 4 0 0 1 0 8H6"/><line x1="4" x2="20" y1="12" y2="12"/></svg>`,
  link: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>`,
  code: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>`,
  list: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>`,
  "list-ordered": `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="10" y1="6" x2="21" y2="6"/><line x1="10" y1="12" x2="21" y2="12"/><line x1="10" y1="18" x2="21" y2="18"/><path d="M4 6h1v4h-1"/><path d="M4 10h2"/><path d="M6 18H4c0-1 2-2 2-3s-1-1.5-2-1"/></svg>`,
  attach: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>`,
};

// Map Trix button classes/attributes to Lucide icon names
const TRIX_ICON_MAP = {
  "trix-button--icon-bold": "bold",
  "trix-button--icon-italic": "italic",
  "trix-button--icon-strike": "strikethrough",
  "trix-button--icon-link": "link",
  "trix-button--icon-code": "code",
  "trix-button--icon-bullet": "list",
  "trix-button--icon-number": "list-ordered",
  "trix-button--icon-attach": "attach",
};

export default class extends Controller {
  static targets = ["editor", "sendButtonTemplate"];

  connect() {
    // Wait for Trix to initialize and find the toolbar
    this.findAndReplaceIcons();
  }

  findAndReplaceIcons() {
    // Find the editor - either the target or any trix-editor in this element
    let editor;
    if (this.hasEditorTarget) {
      editor = this.editorTarget;
    } else {
      editor = this.element.querySelector("trix-editor");
    }

    if (!editor) {
      // Wait a bit for Trix to initialize
      setTimeout(() => this.findAndReplaceIcons(), 100);
      return;
    }

    // Find the toolbar - Trix creates it as a previous sibling
    let toolbar = editor.previousElementSibling;
    if (!toolbar || toolbar.tagName !== "TRIX-TOOLBAR") {
      // Try finding it in the parent or wait for Trix to create it
      toolbar = editor.parentElement?.querySelector("trix-toolbar");
    }

    if (toolbar) {
      // Toolbar exists, replace icons
      this.replaceIconsInToolbar(toolbar);
    } else {
      // Wait for trix-initialize event or check again
      if (editor.editor) {
        // Editor is initialized but toolbar might not be rendered yet
        setTimeout(() => this.findAndReplaceIcons(), 50);
      } else {
        editor.addEventListener(
          "trix-initialize",
          () => {
            setTimeout(() => this.findAndReplaceIcons(), 50);
          },
          { once: true }
        );
      }
    }
  }

  replaceIconsInToolbar(toolbar) {
    const buttons = toolbar.querySelectorAll(".trix-button");

    buttons.forEach((button) => {
      // Find which icon this button should have
      let iconName = null;

      // Check button classes first
      for (const [trixClass, lucideIcon] of Object.entries(TRIX_ICON_MAP)) {
        if (button.classList.contains(trixClass)) {
          iconName = lucideIcon;
          break;
        }
      }

      // If not found by class, check data-trix-attribute
      if (!iconName) {
        const attribute = button.getAttribute("data-trix-attribute");
        if (attribute) {
          iconName = LUCIDE_ICONS[attribute]
            ? attribute
            : TRIX_ICON_MAP[`trix-button--icon-${attribute}`] || null;
        }
      }

      // Replace the icon if we found a match
      if (iconName && LUCIDE_ICONS[iconName]) {
        // Remove existing icon content
        const existingIcon = button.querySelector("svg");
        if (existingIcon) {
          existingIcon.remove();
        }

        // Remove the ::before pseudo-element content by clearing text
        button.textContent = "";

        // Insert new Lucide icon
        button.insertAdjacentHTML("afterbegin", LUCIDE_ICONS[iconName]);
      }

      // Intercept link button clicks
      const action = button.getAttribute("data-trix-action");
      const attribute = button.getAttribute("data-trix-attribute");
      if (
        action === "link" ||
        (attribute === "href" &&
          button.classList.contains("trix-button--icon-link"))
      ) {
        // Remove default click handler
        button.addEventListener(
          "click",
          (e) => {
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
            this.showLinkPopover(button, toolbar);
            return false;
          },
          true
        );

        // Also prevent trix-action-invoke
        button.addEventListener("trix-action-invoke", (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.showLinkPopover(button, toolbar);
        });
      }
    });

    // Remove unwanted buttons
    this.removeUnwantedButtons(toolbar);

    // Hide the default Trix link dialog
    this.hideDefaultLinkDialog(toolbar);

    // Add Send button to the toolbar
    this.addSendButtonToToolbar(toolbar);
  }

  hideDefaultLinkDialog(toolbar) {
    // Hide the default Trix link input dialog
    const linkDialog = toolbar.querySelector(".trix-dialog--link");
    if (linkDialog) {
      linkDialog.style.display = "none";
    }

    // Also hide any link input fields
    const linkInputs = toolbar.querySelectorAll(
      'input[type="url"], input[name*="link"], input[data-trix-input]'
    );
    linkInputs.forEach((input) => {
      if (input.closest(".trix-dialog")) {
        input.closest(".trix-dialog").style.display = "none";
      }
    });
  }

  showLinkPopover(button, toolbar) {
    // Get the editor
    const editor = this.hasEditorTarget
      ? this.editorTarget
      : this.element.querySelector("trix-editor");

    if (!editor || !editor.editor) return;

    // Remove existing popover if any
    const existingPopover = document.querySelector("[data-trix-link-popover]");
    if (existingPopover) {
      existingPopover.remove();
    }

    // Get button position for popover placement
    const buttonRect = button.getBoundingClientRect();
    const toolbarRect = toolbar.getBoundingClientRect();

    // Check if there's an existing link in the selection
    const selection = editor.editor.getSelectedRange();
    let href = null;

    // Simple approach: check if there's a selection and try to get attributes
    if (selection[0] !== selection[1]) {
      // There's a selection, check if it's a link
      const document = editor.editor.getDocument();
      try {
        // Try to get the selected text and check if it has link attributes
        const selectedText = document
          .toString()
          .substring(selection[0], selection[1]);
        // For now, we'll assume no existing link and let the user enter a new one
        href = null;
      } catch (e) {
        href = null;
      }
    }

    // Create popover
    const popover = document.createElement("div");
    popover.setAttribute("data-trix-link-popover", "true");
    popover.className =
      "absolute bg-white border border-gray-200 rounded-lg shadow-lg p-4 z-50 min-w-[300px]";
    // Position above the toolbar
    popover.style.bottom = `${toolbar.offsetHeight + 8}px`;
    popover.style.left = `${button.offsetLeft}px`;

    // Create input field
    const input = document.createElement("input");
    input.type = "url";
    input.placeholder = "Enter a URL...";
    input.value = href || "";
    input.className =
      "w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-500 focus:border-transparent";
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        this.applyLink(editor.editor, input.value);
        popover.remove();
      }
      if (e.key === "Escape") {
        popover.remove();
      }
    });

    // Create button container
    const buttonContainer = document.createElement("div");
    buttonContainer.className = "flex gap-2 mt-3";

    // Create Apply/Link button
    const linkButton = document.createElement("button");
    linkButton.textContent = href ? "Update Link" : "Link";
    linkButton.className =
      "bg-teal-600 hover:bg-teal-700 text-white font-medium py-1.5 px-4 rounded-md transition-colors text-sm";
    linkButton.addEventListener("click", () => {
      this.applyLink(editor.editor, input.value);
      popover.remove();
    });

    // Create Unlink button (only if there's an existing link)
    if (href) {
      const unlinkButton = document.createElement("button");
      unlinkButton.textContent = "Unlink";
      unlinkButton.className =
        "bg-gray-200 hover:bg-gray-300 text-gray-700 font-medium py-1.5 px-4 rounded-md transition-colors text-sm";
      unlinkButton.addEventListener("click", () => {
        editor.editor.deactivateAttribute("href");
        popover.remove();
      });
      buttonContainer.appendChild(unlinkButton);
    }

    // Create Cancel button
    const cancelButton = document.createElement("button");
    cancelButton.textContent = "Cancel";
    cancelButton.className =
      "bg-gray-100 hover:bg-gray-200 text-gray-700 font-medium py-1.5 px-4 rounded-md transition-colors text-sm";
    cancelButton.addEventListener("click", () => {
      popover.remove();
    });

    // Assemble popover
    popover.appendChild(input);
    buttonContainer.appendChild(linkButton);
    buttonContainer.appendChild(cancelButton);
    popover.appendChild(buttonContainer);

    // Add to toolbar container
    toolbar.appendChild(popover);

    // Focus input
    setTimeout(() => input.focus(), 0);

    // Close popover when clicking outside
    const clickOutside = (e) => {
      if (!popover.contains(e.target) && !button.contains(e.target)) {
        popover.remove();
        document.removeEventListener("click", clickOutside);
      }
    };
    setTimeout(() => {
      document.addEventListener("click", clickOutside);
    }, 0);
  }

  applyLink(editor, url) {
    if (!url.trim()) {
      editor.deactivateAttribute("href");
      return;
    }

    // Ensure URL has protocol
    let formattedUrl = url.trim();
    if (!formattedUrl.match(/^https?:\/\//)) {
      formattedUrl = `https://${formattedUrl}`;
    }

    editor.setSelectedRange(editor.getSelectedRange());
    editor.activateAttribute("href", formattedUrl);
  }

  removeUnwantedButtons(toolbar) {
    // Buttons to remove: heading, quote, decrease-nesting-level, increase-nesting-level, undo, redo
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

    // Also check by data-trix-action attribute for any additional heading buttons
    const allButtons = toolbar.querySelectorAll(".trix-button");
    allButtons.forEach((button) => {
      const action = button.getAttribute("data-trix-action");
      const attribute = button.getAttribute("data-trix-attribute");

      // Remove heading buttons (they might have different attributes)
      if (action && action.includes("heading")) {
        button.remove();
      }

      // Remove any other heading variants
      if (attribute && attribute.startsWith("heading")) {
        button.remove();
      }
    });
  }

  addSendButtonToToolbar(toolbar) {
    // Check if send button already exists
    if (toolbar.querySelector("[data-trix-send-button]")) {
      return;
    }

    // Find the button row
    const buttonRow = toolbar.querySelector(".trix-button-row");
    if (!buttonRow) {
      return;
    }

    // Get the send button from template if available
    if (this.hasSendButtonTemplateTarget) {
      const sendButton = this.sendButtonTemplateTarget.content.cloneNode(true);
      const buttonElement = sendButton.querySelector("button");

      if (buttonElement) {
        buttonElement.setAttribute("data-trix-send-button", "true");
        buttonRow.appendChild(buttonElement);
      }
    }
  }
}
