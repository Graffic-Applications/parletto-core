import { TrixEditorBase } from "utils/trix_editor_base";

export class LinkHandler extends TrixEditorBase {
  constructor(controller) {
    super(controller);
  }

  setupPasteHandler() {
    const editor = this.getEditor();
    if (!editor) {
      setTimeout(() => this.setupPasteHandler(), 100);
      return;
    }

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
    editor.addEventListener(
      "paste",
      (e) => {
        this.handlePaste(e, editor);
      },
      true
    );
  }

  handlePaste(e, editorElement) {
    if (!editorElement || !editorElement.editor) return;

    const editor = editorElement.editor;
    const selection = editor.getSelectedRange();

    if (selection[0] === selection[1]) {
      return;
    }

    const clipboardData = e.clipboardData || window.clipboardData;
    if (!clipboardData) {
      return;
    }

    let pastedText = clipboardData.getData("text/plain");
    let pastedUrl = null;

    const htmlData = clipboardData.getData("text/html");
    if (htmlData) {
      const tempDiv = document.createElement("div");
      tempDiv.innerHTML = htmlData;
      const linkElement = tempDiv.querySelector("a[href]");
      if (linkElement && linkElement.href) {
        pastedUrl = linkElement.href;
      }
    }

    if (pastedUrl) {
      pastedText = pastedUrl;
    } else if (!pastedText || !pastedText.trim()) {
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
    const looksLikeUrl = this.isUrl(trimmedPasted);

    if (!looksLikeUrl) {
      return;
    }

    const document = editor.getDocument();
    const selectedText = document
      .toString()
      .substring(selection[0], selection[1]);

    if (!selectedText || !selectedText.trim()) {
      return;
    }

    e.preventDefault();
    e.stopPropagation();

    let formattedUrl = trimmedPasted;
    if (!formattedUrl.match(/^https?:\/\//)) {
      formattedUrl = `https://${formattedUrl}`;
    }

    editor.setSelectedRange(selection);
    editor.activateAttribute("href", formattedUrl);

    const endPos = selection[1];
    editor.setSelectedRange([endPos, endPos]);
    editorElement.focus();
  }

  isUrl(text) {
    const hasProtocol =
      text.startsWith("http://") ||
      text.startsWith("https://") ||
      text.startsWith("//");
    const hasDomainLikePattern =
      text.includes(".") &&
      text.length > 3 &&
      text.match(/[a-zA-Z0-9]+\.[a-zA-Z0-9]/);
    const hasUrlPatterns =
      text.includes("/") || text.includes("?") || text.includes("#");

    return hasProtocol || hasDomainLikePattern || hasUrlPatterns;
  }

  captureLinkInfo(editor) {
    if (!editor || !editor.editor) {
      return { href: null, selectedText: "" };
    }

    let href = null;
    let selectedText = "";

    try {
      const windowSelection = window.getSelection();
      if (windowSelection && windowSelection.rangeCount > 0) {
        const range = windowSelection.getRangeAt(0);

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

    if (!href) {
      const selection = editor.editor.getSelectedRange();
      const document = editor.editor.getDocument();
      try {
        if (selection[0] !== selection[1]) {
          selectedText = document
            .toString()
            .substring(selection[0], selection[1]);
        }

        const htmlContent = editor.innerHTML;
        const parser = new DOMParser();
        const doc = parser.parseFromString(htmlContent, "text/html");
        const links = doc.querySelectorAll("a[href]");

        const trimmedSelected = selectedText.trim();
        for (const link of links) {
          const linkText = (link.textContent || link.innerText || "").trim();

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
              if (!selectedText && linkText) {
                selectedText = linkText;
              }
              break;
            }
          }
        }

        if (!href && selection[0] === selection[1]) {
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
    const editor = this.getEditor();
    if (!editor || !editor.editor) return;

    const existingPopover = document.querySelector("[data-trix-link-popover]");
    if (existingPopover) {
      existingPopover.remove();
    }

    const buttonRect = button.getBoundingClientRect();
    const toolbarRect = toolbar.getBoundingClientRect();

    let href = null;
    let selectedText = "";

    if (linkInfo) {
      href = linkInfo.href;
      selectedText = linkInfo.selectedText;
    } else {
      const info = this.captureLinkInfo(editor);
      href = info.href;
      selectedText = info.selectedText;
    }

    const popover = document.createElement("div");
    popover.setAttribute("data-trix-link-popover", "true");
    popover.className =
      "fixed bg-white border border-gray-200 rounded-lg shadow-lg p-4 z-50 min-w-[300px] flex flex-col";
    // Position will be set after appending to body

    const formContainer = document.createElement("div");
    formContainer.className = "flex flex-col gap-3";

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

    const buttonContainer = document.createElement("div");
    buttonContainer.className = "flex gap-2 mt-3";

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

    const cancelButton = document.createElement("button");
    cancelButton.textContent = "Cancel";
    cancelButton.className =
      "bg-gray-100 hover:bg-gray-200 text-gray-700 font-medium py-1.5 px-4 rounded-md transition-colors text-sm";
    cancelButton.addEventListener("click", () => {
      popover.remove();
    });

    formContainer.appendChild(textLabel);
    formContainer.appendChild(textInput);
    formContainer.appendChild(urlLabel);
    formContainer.appendChild(urlInput);

    popover.appendChild(formContainer);
    buttonContainer.appendChild(linkButton);
    buttonContainer.appendChild(cancelButton);
    popover.appendChild(buttonContainer);

    // Append to body to avoid clipping from overflow containers
    document.body.appendChild(popover);

    // Position the popover using fixed positioning relative to viewport
    requestAnimationFrame(() => {
      const popoverRect = popover.getBoundingClientRect();
      const viewportHeight = window.innerHeight;
      const viewportWidth = window.innerWidth;
      const margin = 8;

      // Position above the button by default
      let top = buttonRect.top - popoverRect.height - 8;
      let left = buttonRect.left;

      // Ensure popover stays within viewport
      if (left + popoverRect.width > viewportWidth - margin) {
        left = viewportWidth - popoverRect.width - margin;
      } else if (left < margin) {
        left = margin;
      }

      // If popover would go above viewport, position below button instead
      if (top < margin) {
        top = buttonRect.bottom + 8;
        // If still doesn't fit, position at top of viewport
        if (top + popoverRect.height > viewportHeight - margin) {
          top = margin;
        }
      } else if (top + popoverRect.height > viewportHeight - margin) {
        top = viewportHeight - popoverRect.height - margin;
      }

      popover.style.top = `${top}px`;
      popover.style.left = `${left}px`;
    });

    setTimeout(() => {
      if (selectedText) {
        urlInput.focus();
      } else {
        textInput.focus();
      }
    }, 0);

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

    let formattedUrl = url.trim();
    if (!formattedUrl.match(/^https?:\/\//)) {
      formattedUrl = `https://${formattedUrl}`;
    }

    const selection = editor.getSelectedRange();
    const hasSelection = selection[0] !== selection[1];
    const trimmedLinkText = linkText ? linkText.trim() : "";
    const hasLinkText = trimmedLinkText.length > 0;

    let editorElement = this.getEditor();

    if (hasLinkText) {
      if (hasSelection && trimmedLinkText === originalSelectedText) {
        editor.setSelectedRange(selection);
        editor.deactivateAttribute("href");
        editor.activateAttribute("href", formattedUrl);
        const endPos = selection[1];
        editor.setSelectedRange([endPos, endPos]);
      } else if (hasSelection) {
        editor.setSelectedRange(selection);
        editor.deactivateAttribute("href");
        const escapedUrl = this.escapeHtml(formattedUrl);
        const escapedText = this.escapeHtml(trimmedLinkText);
        const linkHTML = `<a href="${escapedUrl}">${escapedText}</a>`;
        const cursorPosBefore = selection[0];
        editor.insertHTML(linkHTML);
        setTimeout(() => {
          const endPos = cursorPosBefore + trimmedLinkText.length;
          editor.setSelectedRange([endPos, endPos]);
          if (editorElement) {
            editorElement.focus();
          }
        }, 0);
      } else {
        const escapedUrl = this.escapeHtml(formattedUrl);
        const escapedText = this.escapeHtml(trimmedLinkText);
        const linkHTML = `<a href="${escapedUrl}">${escapedText}</a>`;

        const cursorPosBefore = selection[0];
        editor.insertHTML(linkHTML);

        setTimeout(() => {
          const endPos = cursorPosBefore + trimmedLinkText.length;
          editor.setSelectedRange([endPos, endPos]);

          if (editorElement) {
            editorElement.focus();
          }
        }, 0);
        return;
      }
    } else {
      if (hasSelection) {
        editor.setSelectedRange(selection);
        editor.activateAttribute("href", formattedUrl);
        const endPos = selection[1];
        editor.setSelectedRange([endPos, endPos]);
      } else {
        editor.setSelectedRange(selection);
        editor.activateAttribute("href", formattedUrl);
      }
    }

    if (editorElement) {
      editorElement.focus();
    }
  }

  escapeHtml(text) {
    const div = document.createElement("div");
    div.textContent = text;
    return div.innerHTML;
  }

  setupLinkButton(button, toolbar) {
    let preCapturedLinkInfo = null;

    button.addEventListener(
      "mousedown",
      (e) => {
        const editorElement = this.getEditor();
        preCapturedLinkInfo = this.captureLinkInfo(editorElement);
      },
      true
    );

    button.addEventListener(
      "click",
      (e) => {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        const editorElement = this.getEditor();

        let linkInfo = preCapturedLinkInfo;
        if (!linkInfo || !linkInfo.href) {
          linkInfo = this.captureLinkInfo(editorElement);
        }
        this.showLinkPopover(button, toolbar, linkInfo);
        preCapturedLinkInfo = null;
        return false;
      },
      true
    );

    button.addEventListener("trix-action-invoke", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const editorElement = this.getEditor();
      const linkInfo = this.captureLinkInfo(editorElement);
      this.showLinkPopover(button, toolbar, linkInfo);
    });
  }
}
