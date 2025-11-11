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
    // Set up paste event handling
    this.setupPasteHandler();
  }

  setupPasteHandler() {
    // Find the editor - either the target or any trix-editor in this element
    let editor;
    if (this.hasEditorTarget) {
      editor = this.editorTarget;
    } else {
      editor = this.element.querySelector("trix-editor");
    }

    if (!editor) {
      // Wait a bit for Trix to initialize
      setTimeout(() => this.setupPasteHandler(), 100);
      return;
    }

    // Wait for Trix to be fully initialized
    if (!editor.editor) {
      editor.addEventListener(
        "trix-initialize",
        () => {
          this.attachPasteListener(editor);
        },
        { once: true }
      );
    } else {
      this.attachPasteListener(editor);
    }
  }

  attachPasteListener(editor) {
    // Handle paste events (both keyboard and context menu)
    // Use capture phase to intercept before Trix processes it
    editor.addEventListener(
      "paste",
      (e) => {
        this.handlePaste(e, editor);
      },
      true
    ); // Use capture phase
  }

  handlePaste(e, editorElement) {
    if (!editorElement || !editorElement.editor) return;

    const editor = editorElement.editor;
    const selection = editor.getSelectedRange();

    // Check if there's selected text
    if (selection[0] === selection[1]) {
      // No selection, let Trix handle paste normally
      return;
    }

    // Get the clipboard data
    const clipboardData = e.clipboardData || window.clipboardData;
    if (!clipboardData) {
      // Fallback: try to get from the event
      return;
    }

    // Get pasted text (should be a URL)
    // Try text/plain first, then extract from HTML if available
    let pastedText = clipboardData.getData("text/plain");
    let pastedUrl = null;

    // Check if HTML contains a link with an href
    const htmlData = clipboardData.getData("text/html");
    if (htmlData) {
      const tempDiv = document.createElement("div");
      tempDiv.innerHTML = htmlData;
      const linkElement = tempDiv.querySelector("a[href]");
      if (linkElement && linkElement.href) {
        pastedUrl = linkElement.href;
      }
    }

    // Use the URL from HTML link if available, otherwise use pasted text
    if (pastedUrl) {
      pastedText = pastedUrl;
    } else if (!pastedText || !pastedText.trim()) {
      // If no text/plain, try extracting text from HTML
      if (htmlData) {
        const tempDiv = document.createElement("div");
        tempDiv.innerHTML = htmlData;
        pastedText = tempDiv.textContent || tempDiv.innerText || "";
      }
    }

    if (!pastedText || !pastedText.trim()) {
      return;
    }

    const trimmedPasted = pastedText.trim();

    // Check if it looks like a URL
    // Accept if it starts with http:// or https://, or contains a dot with characters on both sides (likely a domain)
    // or contains common URL patterns like /, ?, #, etc.
    const hasProtocol =
      trimmedPasted.startsWith("http://") ||
      trimmedPasted.startsWith("https://") ||
      trimmedPasted.startsWith("//");
    const hasDomainLikePattern =
      trimmedPasted.includes(".") &&
      trimmedPasted.length > 3 &&
      trimmedPasted.match(/[a-zA-Z0-9]+\.[a-zA-Z0-9]/); // Has chars before and after dot
    const hasUrlPatterns =
      trimmedPasted.includes("/") ||
      trimmedPasted.includes("?") ||
      trimmedPasted.includes("#");

    const looksLikeUrl = hasProtocol || hasDomainLikePattern || hasUrlPatterns;

    // If it doesn't look like a URL, let Trix handle it normally
    if (!looksLikeUrl) {
      return;
    }

    // Get the selected text
    const document = editor.getDocument();
    const selectedText = document
      .toString()
      .substring(selection[0], selection[1]);

    if (!selectedText || !selectedText.trim()) {
      return;
    }

    // Prevent default paste behavior
    e.preventDefault();
    e.stopPropagation();

    // Format the URL
    let formattedUrl = trimmedPasted;
    if (!formattedUrl.match(/^https?:\/\//)) {
      formattedUrl = `https://${formattedUrl}`;
    }

    // Convert selected text to link
    editor.setSelectedRange(selection);
    editor.activateAttribute("href", formattedUrl);

    // Position cursor after the link
    const endPos = selection[1];
    editor.setSelectedRange([endPos, endPos]);

    // Focus the editor
    editorElement.focus();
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
        // Store link info captured on mousedown (before click clears selection)
        let preCapturedLinkInfo = null;

        // Capture selection on mousedown BEFORE click clears it
        button.addEventListener(
          "mousedown",
          (e) => {
            // Get the editor element
            const editorElement = this.hasEditorTarget
              ? this.editorTarget
              : this.element.querySelector("trix-editor");
            // Capture link info while selection is still intact
            preCapturedLinkInfo = this.captureLinkInfo(editorElement);
          },
          true
        );

        // Remove default click handler
        button.addEventListener(
          "click",
          (e) => {
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
            // Get the editor element
            const editorElement = this.hasEditorTarget
              ? this.editorTarget
              : this.element.querySelector("trix-editor");

            // Use pre-captured info if available, otherwise try to capture now
            let linkInfo = preCapturedLinkInfo;
            if (!linkInfo || !linkInfo.href) {
              linkInfo = this.captureLinkInfo(editorElement);
            }
            this.showLinkPopover(button, toolbar, linkInfo);
            // Clear the pre-captured info after use
            preCapturedLinkInfo = null;
            return false;
          },
          true
        );

        // Also prevent trix-action-invoke
        button.addEventListener("trix-action-invoke", (e) => {
          e.preventDefault();
          e.stopPropagation();
          // Get the editor element
          const editorElement = this.hasEditorTarget
            ? this.editorTarget
            : this.element.querySelector("trix-editor");
          // Capture link info before showing popover
          const linkInfo = this.captureLinkInfo(editorElement);
          this.showLinkPopover(button, toolbar, linkInfo);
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

  captureLinkInfo(editor) {
    // Capture link information immediately, before selection might change
    // This should be called right when the button is clicked
    if (!editor || !editor.editor) {
      return { href: null, selectedText: "" };
    }

    let href = null;
    let selectedText = "";

    // First, try to get link info from the DOM directly (most reliable)
    try {
      const windowSelection = window.getSelection();
      if (windowSelection && windowSelection.rangeCount > 0) {
        const range = windowSelection.getRangeAt(0);

        // Helper function to walk up DOM tree and find link
        const findLinkInNode = (startNode) => {
          let node = startNode;
          while (node && node !== editor && editor.contains(node)) {
            if (node.nodeType === Node.ELEMENT_NODE && node.tagName === "A") {
              return node;
            }
            node = node.parentNode;
          }
          return null;
        };

        // Check common ancestor, start container, and end container
        const linkNode =
          findLinkInNode(range.commonAncestorContainer) ||
          findLinkInNode(range.startContainer) ||
          findLinkInNode(range.endContainer);

        if (linkNode) {
          href = linkNode.getAttribute("href");
          selectedText = linkNode.textContent || linkNode.innerText || "";
        }
      }
    } catch (e) {
      // Continue to fallback method
    }

    // Fallback: Get selected text and try to match with links in HTML
    if (!href) {
      const selection = editor.editor.getSelectedRange();
      const document = editor.editor.getDocument();
      try {
        if (selection[0] !== selection[1]) {
          // Has selection - get the selected text
          selectedText = document
            .toString()
            .substring(selection[0], selection[1]);
        }

        // Try to extract href from the selection if it's already a link
        // Get the HTML content and parse it to find links
        // Use editor.innerHTML instead of toHTMLString() which doesn't exist
        const htmlContent = editor.innerHTML;
        const parser = new DOMParser();
        const doc = parser.parseFromString(htmlContent, "text/html");
        const links = doc.querySelectorAll("a[href]");

        // Find which link contains our selected text
        // We'll match by text content
        const trimmedSelected = selectedText.trim();
        for (const link of links) {
          const linkText = (link.textContent || link.innerText || "").trim();

          // Check if the selected text matches the link text
          // Handle cases where selection might be partial or exact match
          if (
            linkText &&
            trimmedSelected &&
            (linkText === trimmedSelected ||
              linkText.includes(trimmedSelected) ||
              trimmedSelected.includes(linkText))
          ) {
            const linkHref = link.getAttribute("href");
            if (linkHref) {
              href = linkHref;
              // Use the full link text if we didn't have selected text
              if (!selectedText && linkText) {
                selectedText = linkText;
              }
              break;
            }
          }
        }

        // If still no href and no selection, check cursor position
        if (!href && selection[0] === selection[1]) {
          // Find which link the cursor is in by counting text positions
          let textPos = 0;
          for (const link of links) {
            const linkText = link.textContent || "";
            const linkStart = textPos;
            const linkEnd = textPos + linkText.length;

            if (selection[0] >= linkStart && selection[0] <= linkEnd) {
              href = link.getAttribute("href");
              selectedText = linkText;
              break;
            }

            // Move past this link's text
            textPos = linkEnd;
          }
        }
      } catch (e) {
        // If we can't determine, href remains null
      }
    }

    return { href, selectedText };
  }

  showLinkPopover(button, toolbar, linkInfo = null) {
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

    // Use pre-captured link info if provided, otherwise try to detect it now
    let href = null;
    let selectedText = "";

    if (linkInfo) {
      href = linkInfo.href;
      selectedText = linkInfo.selectedText;
    } else {
      // Fallback: try to capture it now (might not work if selection changed)
      const info = this.captureLinkInfo(editor);
      href = info.href;
      selectedText = info.selectedText;
    }

    // Create popover
    const popover = document.createElement("div");
    popover.setAttribute("data-trix-link-popover", "true");
    popover.className =
      "absolute bg-white border border-gray-200 rounded-lg shadow-lg p-4 z-50 min-w-[300px] flex flex-col";
    // Position above the toolbar
    popover.style.bottom = `${toolbar.offsetHeight + 8}px`;
    popover.style.left = `${button.offsetLeft}px`;

    // Create form container
    const formContainer = document.createElement("div");
    formContainer.className = "flex flex-col gap-3";

    // Create text input field with label
    const textLabel = document.createElement("label");
    textLabel.textContent = "Link text";
    textLabel.className = "text-sm font-medium text-gray-700";
    textLabel.setAttribute("for", "trix-link-text");

    const textInput = document.createElement("input");
    textInput.type = "text";
    textInput.id = "trix-link-text";
    textInput.placeholder = "Link text";
    textInput.value = selectedText;
    textInput.className =
      "w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-500 focus:border-transparent";
    textInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        urlInput.focus();
      }
      if (e.key === "Escape") {
        popover.remove();
      }
    });

    // Create URL input field with label
    const urlLabel = document.createElement("label");
    urlLabel.textContent = "URL";
    urlLabel.className = "text-sm font-medium text-gray-700";
    urlLabel.setAttribute("for", "trix-link-url");

    const urlInput = document.createElement("input");
    urlInput.type = "url";
    urlInput.id = "trix-link-url";
    urlInput.placeholder = "Enter a URL...";
    urlInput.value = href || "";
    urlInput.className =
      "w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-500 focus:border-transparent";
    urlInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        this.applyLink(
          editor.editor,
          urlInput.value,
          textInput.value,
          selectedText
        );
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
    linkButton.textContent = href ? "Update Link" : "Add Link";
    linkButton.className =
      "bg-teal-600 hover:bg-teal-700 text-white font-medium py-1.5 px-4 rounded-md transition-colors text-sm";
    linkButton.addEventListener("click", () => {
      this.applyLink(
        editor.editor,
        urlInput.value,
        textInput.value,
        selectedText
      );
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

    // Assemble form container
    formContainer.appendChild(textLabel);
    formContainer.appendChild(textInput);
    formContainer.appendChild(urlLabel);
    formContainer.appendChild(urlInput);

    // Assemble popover
    popover.appendChild(formContainer);
    buttonContainer.appendChild(linkButton);
    buttonContainer.appendChild(cancelButton);
    popover.appendChild(buttonContainer);

    // Add to toolbar container
    toolbar.appendChild(popover);

    // Focus text input if there's no selected text, otherwise focus URL input
    setTimeout(() => {
      if (selectedText) {
        urlInput.focus();
      } else {
        textInput.focus();
      }
    }, 0);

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

  applyLink(editor, url, linkText, originalSelectedText) {
    if (!url.trim()) {
      editor.deactivateAttribute("href");
      return;
    }

    // Ensure URL has protocol
    let formattedUrl = url.trim();
    if (!formattedUrl.match(/^https?:\/\//)) {
      formattedUrl = `https://${formattedUrl}`;
    }

    const selection = editor.getSelectedRange();
    const hasSelection = selection[0] !== selection[1];
    const trimmedLinkText = linkText ? linkText.trim() : "";
    const hasLinkText = trimmedLinkText.length > 0;

    // Get the editor DOM element for focusing
    // The editor parameter is the Trix editor instance, we need the DOM element
    let editorElement = null;
    if (this.hasEditorTarget) {
      editorElement = this.editorTarget;
    } else {
      editorElement = this.element.querySelector("trix-editor");
    }

    // Determine what text to use for the link
    if (hasLinkText) {
      // User provided link text
      if (hasSelection && trimmedLinkText === originalSelectedText) {
        // Link text matches selection, update the URL
        // First deactivate any existing link to avoid issues when updating
        editor.setSelectedRange(selection);
        editor.deactivateAttribute("href");
        // Now apply the new link attribute
        editor.activateAttribute("href", formattedUrl);
        // Position cursor after the link
        const endPos = selection[1];
        editor.setSelectedRange([endPos, endPos]);
      } else if (hasSelection) {
        // Link text is different from selection, replace selection with new text
        // First, deactivate any existing link attribute to avoid duplication
        editor.setSelectedRange(selection);
        editor.deactivateAttribute("href");
        // Now replace the selection with new link HTML
        // Escape the URL and text to prevent XSS
        const escapedUrl = this.escapeHtml(formattedUrl);
        const escapedText = this.escapeHtml(trimmedLinkText);
        const linkHTML = `<a href="${escapedUrl}">${escapedText}</a>`;
        // Insert the link HTML - this will replace the selection
        const cursorPosBefore = selection[0];
        editor.insertHTML(linkHTML);
        // Position cursor after the link
        setTimeout(() => {
          const endPos = cursorPosBefore + trimmedLinkText.length;
          editor.setSelectedRange([endPos, endPos]);
          if (editorElement) {
            editorElement.focus();
          }
        }, 0);
      } else {
        // No selection - insert link HTML directly
        // Escape the URL and text to prevent XSS
        const escapedUrl = this.escapeHtml(formattedUrl);
        const escapedText = this.escapeHtml(trimmedLinkText);
        const linkHTML = `<a href="${escapedUrl}">${escapedText}</a>`;

        // Insert the link HTML directly - Trix will parse and insert it properly
        const cursorPosBefore = selection[0];
        editor.insertHTML(linkHTML);

        // Position cursor after the link
        // After insertHTML, the cursor is at the start of the inserted content
        // We need to move it to after the link text
        setTimeout(() => {
          // Calculate the end position: start position + length of link text
          const endPos = cursorPosBefore + trimmedLinkText.length;
          editor.setSelectedRange([endPos, endPos]);

          // Focus the editor
          if (editorElement) {
            editorElement.focus();
          }
        }, 0);
        return; // Early return since we handled focus in setTimeout
      }
    } else {
      // No link text provided
      if (hasSelection) {
        // Use existing selection
        editor.setSelectedRange(selection);
        editor.activateAttribute("href", formattedUrl);
        // Position cursor after the link
        const endPos = selection[1];
        editor.setSelectedRange([endPos, endPos]);
      } else {
        // No selection and no text - Trix will use the URL as the link text
        // Just apply the href at the current cursor position
        editor.setSelectedRange(selection);
        editor.activateAttribute("href", formattedUrl);
        // Cursor will be after the inserted URL link
      }
    }

    // Focus the editor after applying the link
    if (editorElement) {
      editorElement.focus();
    }
  }

  escapeHtml(text) {
    const div = document.createElement("div");
    div.textContent = text;
    return div.innerHTML;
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
