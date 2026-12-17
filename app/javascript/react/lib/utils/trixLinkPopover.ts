import type { TrixEditorElement } from "../types/trix";

function escapeHtml(text: string): string {
  const div = document.createElement("div");
  div.textContent = text;
  return div.innerHTML;
}

export function captureLinkInfo(editorElement: HTMLElement): {
  href: string | null;
  selectedText: string;
} {
  const result = { href: null as string | null, selectedText: "" };
  const editorElementWithTrix = editorElement as unknown as {
    editor?: TrixEditorElement["editor"];
  };
  if (!editorElementWithTrix || !editorElementWithTrix.editor) {
    return result;
  }

  let href: string | null = null;
  let selectedText = "";

  try {
    const windowSelection = window.getSelection();
    if (windowSelection && windowSelection.rangeCount > 0) {
      const range = windowSelection.getRangeAt(0);

      const findLinkInNode = (
        startNode: Node | null,
      ): HTMLAnchorElement | null => {
        let node: Node | null = startNode;
        while (node && node !== editorElement && editorElement.contains(node)) {
          if (
            node.nodeType === Node.ELEMENT_NODE &&
            (node as HTMLElement).tagName === "A"
          ) {
            return node as HTMLAnchorElement;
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
        selectedText = linkNode.textContent || linkNode.innerHTML || "";
      }
    }
  } catch {
    // Ignore selection errors and fall back to document parsing below
  }

  if (!href) {
    const selection = editorElementWithTrix.editor.getSelectedRange();
    const documentModel = editorElementWithTrix.editor.getDocument();
    try {
      if (selection[0] !== selection[1]) {
        selectedText = documentModel
          .toString()
          .substring(selection[0], selection[1]);
      }

      const htmlContent = editorElement.innerHTML;
      const parser = new DOMParser();
      const doc = parser.parseFromString(htmlContent, "text/html");
      const links = doc.querySelectorAll<HTMLAnchorElement>("a[href]");

      const trimmedSelected = selectedText.trim();
      for (const link of Array.from(links)) {
        const linkText = (link.textContent || link.innerHTML || "").trim();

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
        for (const link of Array.from(links)) {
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
    } catch {
      // If we can't determine, href remains null
    }
  }

  return { href, selectedText };
}

export function applyLink(
  editorElement: HTMLElement,
  url: string,
  linkText: string,
  originalSelectedText: string,
): void {
  const editorElementWithTrix = editorElement as unknown as {
    editor?: TrixEditorElement["editor"];
  };
  if (!editorElementWithTrix || !editorElementWithTrix.editor) return;

  const editor = editorElementWithTrix.editor;

  if (!url.trim()) {
    editor.deactivateAttribute?.("href");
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

  if (hasLinkText) {
    if (hasSelection && trimmedLinkText === originalSelectedText) {
      editor.setSelectedRange(selection);
      editor.deactivateAttribute?.("href");
      editor.activateAttribute?.("href", formattedUrl);
      const endPos = selection[1];
      editor.setSelectedRange([endPos, endPos]);
    } else if (hasSelection) {
      editor.setSelectedRange(selection);
      editor.deactivateAttribute?.("href");
      const escapedUrl = escapeHtml(formattedUrl);
      const escapedText = escapeHtml(trimmedLinkText);
      const linkHTML = `<a href="${escapedUrl}">${escapedText}</a>`;
      const cursorPosBefore = selection[0];
      editor.insertHTML?.(linkHTML);
      setTimeout(() => {
        const endPos = cursorPosBefore + trimmedLinkText.length;
        editor.setSelectedRange([endPos, endPos]);
        editorElement.focus();
      }, 0);
    } else {
      const escapedUrl = escapeHtml(formattedUrl);
      const escapedText = escapeHtml(trimmedLinkText);
      const linkHTML = `<a href="${escapedUrl}">${escapedText}</a>`;

      const cursorPosBefore = selection[0];
      editor.insertHTML?.(linkHTML);

      setTimeout(() => {
        const endPos = cursorPosBefore + trimmedLinkText.length;
        editor.setSelectedRange([endPos, endPos]);
        editorElement.focus();
      }, 0);
      return;
    }
  } else {
    if (hasSelection) {
      editor.setSelectedRange(selection);
      editor.activateAttribute?.("href", formattedUrl);
      const endPos = selection[1];
      editor.setSelectedRange([endPos, endPos]);
    } else {
      editor.setSelectedRange(selection);
      editor.activateAttribute?.("href", formattedUrl);
    }
  }

  editorElement.focus();
}

// Removes the open popover and its viewport listeners
let closeActivePopover: (() => void) | null = null;

export function showLinkPopover(
  editorElement: HTMLElement,
  button: HTMLElement,
  toolbar: HTMLElement,
  preCaptured?: { href: string | null; selectedText: string },
): void {
  const editorElementWithTrix = editorElement as unknown as {
    editor?: TrixEditorElement["editor"];
  };
  if (!editorElementWithTrix || !editorElementWithTrix.editor) return;

  const existingPopover = document.querySelector<HTMLElement>(
    "[data-trix-link-popover]",
  );
  closeActivePopover?.();
  if (existingPopover) {
    existingPopover.remove();
  }

  toolbar.getBoundingClientRect();

  let href: string | null = null;
  let selectedText = "";

  if (preCaptured) {
    href = preCaptured.href;
    selectedText = preCaptured.selectedText;
  } else {
    const info = captureLinkInfo(editorElement);
    href = info.href;
    selectedText = info.selectedText;
  }

  const popover = document.createElement("div");
  popover.setAttribute("data-trix-link-popover", "true");
  popover.className =
    "fixed bg-white border border-gray-200 rounded-lg shadow-lg p-4 z-50 min-w-[300px] flex flex-col";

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
    "w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-parletto-plum focus:border-transparent";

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
    "w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-parletto-plum focus:border-transparent";

  const buttonContainer = document.createElement("div");
  buttonContainer.className = "flex gap-2 mt-3";

  const linkButton = document.createElement("button");
  linkButton.textContent = href ? "Update Link" : "Add Link";
  linkButton.className =
    "bg-parletto-plum hover:bg-parletto-plum/90 text-off-white font-medium py-1.5 px-4 rounded-md transition-colors text-sm";

  const cancelButton = document.createElement("button");
  cancelButton.textContent = "Cancel";
  cancelButton.className =
    "bg-gray-100 hover:bg-gray-200 text-gray-700 font-medium py-1.5 px-4 rounded-md transition-colors text-sm";

  linkButton.addEventListener("click", () => {
    applyLink(editorElement, urlInput.value, textInput.value, selectedText);
    close();
  });

  cancelButton.addEventListener("click", () => {
    close();
  });

  if (href) {
    const unlinkButton = document.createElement("button");
    unlinkButton.textContent = "Unlink";
    unlinkButton.className =
      "bg-gray-200 hover:bg-gray-300 text-gray-700 font-medium py-1.5 px-4 rounded-md transition-colors text-sm";
    unlinkButton.addEventListener("click", () => {
      editorElementWithTrix.editor?.deactivateAttribute?.("href");
      close();
    });
    buttonContainer.appendChild(unlinkButton);
  }

  formContainer.appendChild(textLabel);
  formContainer.appendChild(textInput);
  formContainer.appendChild(urlLabel);
  formContainer.appendChild(urlInput);

  popover.appendChild(formContainer);
  buttonContainer.appendChild(linkButton);
  buttonContainer.appendChild(cancelButton);
  popover.appendChild(buttonContainer);

  document.body.appendChild(popover);

  // Position the popover above the toolbar button (similar to LinkHandler).
  // On a phone the keyboard opens after this, when the popover's input takes
  // focus, and the composer moves up with the shrunk viewport; so measure the
  // button again on every viewport change, and keep inside the visible part.
  const position = () => {
    if (!popover.isConnected) return;
    const buttonRect = button.getBoundingClientRect();
    const popoverRect = popover.getBoundingClientRect();
    const viewport = window.visualViewport;
    const viewportTop = viewport ? viewport.offsetTop : 0;
    const viewportLeft = viewport ? viewport.offsetLeft : 0;
    const viewportBottom = viewportTop + (viewport ? viewport.height : window.innerHeight);
    const viewportRight = viewportLeft + (viewport ? viewport.width : window.innerWidth);
    const margin = 8;

    let top = buttonRect.top - popoverRect.height - 8;
    let left = buttonRect.left;

    if (left + popoverRect.width > viewportRight - margin) {
      left = viewportRight - popoverRect.width - margin;
    } else if (left < viewportLeft + margin) {
      left = viewportLeft + margin;
    }

    if (top < viewportTop + margin) {
      top = buttonRect.bottom + 8;
      if (top + popoverRect.height > viewportBottom - margin) {
        top = viewportTop + margin;
      }
    } else if (top + popoverRect.height > viewportBottom - margin) {
      top = viewportBottom - popoverRect.height - margin;
    }

    popover.style.top = `${top}px`;
    popover.style.left = `${left}px`;
  };
  requestAnimationFrame(position);
  window.addEventListener("resize", position);
  window.visualViewport?.addEventListener("resize", position);
  window.visualViewport?.addEventListener("scroll", position);

  setTimeout(() => {
    if (selectedText) {
      urlInput.focus();
    } else {
      textInput.focus();
    }
  }, 0);

  const clickOutside = (e: MouseEvent) => {
    if (
      !popover.contains(e.target as Node) &&
      !button.contains(e.target as Node)
    ) {
      close();
    }
  };

  setTimeout(() => {
    if (popover.isConnected) document.addEventListener("click", clickOutside);
  }, 0);

  function close() {
    popover.remove();
    window.removeEventListener("resize", position);
    window.visualViewport?.removeEventListener("resize", position);
    window.visualViewport?.removeEventListener("scroll", position);
    document.removeEventListener("click", clickOutside);
    if (closeActivePopover === close) closeActivePopover = null;
  }
  closeActivePopover = close;
}
