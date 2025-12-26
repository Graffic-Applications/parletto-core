import { useEffect } from "react";
import type { RefObject } from "react";
import type { TrixEditorElement } from "../types/trix";

// Lucide icon SVG paths (copied from icon_replacer.js)
const LUCIDE_ICONS: Record<string, string> = {
  bold: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 4h8a4 4 0 0 1 4 4 4 4 0 0 1-4 4H6z"/><path d="M6 12h9a4 4 0 0 1 4 4 4 4 0 0 1-4 4H6z"/></svg>`,
  italic: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="19" y1="4" x2="10" y2="4"/><line x1="14" y1="20" x2="5" y2="20"/><line x1="15" y1="4" x2="9" y2="20"/></svg>`,
  strikethrough: `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-strikethrough-icon lucide-strikethrough"><path d="M16 4H9a3 3 0 0 0-2.83 4"/><path d="M14 12a4 4 0 0 1 0 8H6"/><line x1="4" x2="20" y1="12" y2="12"/></svg>`,
  link: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>`,
  code: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>`,
  list: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>`,
  "list-ordered": `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="10" y1="6" x2="21" y2="6"/><line x1="10" y1="12" x2="21" y2="12"/><line x1="10" y1="18" x2="21" y2="18"/><path d="M4 6h1v4h-1"/><path d="M4 10h2"/><path d="M6 18H4c0-1 2-2 2-3s-1-1.5-2-1"/></svg>`,
  attach: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>`,
};

// Map Trix button classes/attributes to Lucide icon names (from icon_replacer.js)
const TRIX_ICON_MAP: Record<string, string> = {
  "trix-button--icon-bold": "bold",
  "trix-button--icon-italic": "italic",
  "trix-button--icon-strike": "strikethrough",
  "trix-button--icon-link": "link",
  "trix-button--icon-code": "code",
  "trix-button--icon-bullet": "list",
  "trix-button--icon-number": "list-ordered",
  "trix-button--icon-attach": "attach",
};

export interface UseTrixToolbarOptions {
  editorRef: RefObject<TrixEditorElement | null>;
  /**
   * Optional selector for a <template> element that contains
   * a send button to inject into the toolbar.
   * Defaults to '[data-trix-send-button-template]'.
   */
  sendButtonTemplateSelector?: string;
}

function findToolbar(editor: HTMLElement): HTMLElement | null {
  let toolbar = editor.previousElementSibling as HTMLElement | null;
  if (!toolbar || toolbar.tagName !== "TRIX-TOOLBAR") {
    toolbar = editor.parentElement?.querySelector("trix-toolbar") || null;
  }
  return toolbar;
}

function replaceIconsInToolbar(
  toolbar: HTMLElement,
  onLinkButtonReady: (button: HTMLElement) => void
) {
  const buttons = toolbar.querySelectorAll<HTMLButtonElement>(".trix-button");

  buttons.forEach((button) => {
    let iconName: string | null = null;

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
      const existingIcon = button.querySelector("svg");
      if (existingIcon) {
        existingIcon.remove();
      }

      button.textContent = "";
      button.insertAdjacentHTML("afterbegin", LUCIDE_ICONS[iconName]);
    }

    // Allow caller to hook into the link button
    const action = button.getAttribute("data-trix-action");
    const attribute = button.getAttribute("data-trix-attribute");
    if (
      action === "link" ||
      (attribute === "href" &&
        button.classList.contains("trix-button--icon-link"))
    ) {
      onLinkButtonReady(button);
    }
  });
}

function removeUnwantedButtons(toolbar: HTMLElement) {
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

  const allButtons =
    toolbar.querySelectorAll<HTMLButtonElement>(".trix-button");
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

function hideDefaultLinkDialog(toolbar: HTMLElement) {
  const linkDialog = toolbar.querySelector<HTMLElement>(".trix-dialog--link");
  if (linkDialog) {
    linkDialog.style.display = "none";
  }

  const linkInputs = toolbar.querySelectorAll<HTMLInputElement>(
    'input[type="url"], input[name*="link"], input[data-trix-input]'
  );
  linkInputs.forEach((input) => {
    const dialog = input.closest(".trix-dialog") as HTMLElement | null;
    if (dialog) {
      dialog.style.display = "none";
    }
  });
}

function injectSendButton(
  editor: HTMLElement,
  toolbar: HTMLElement,
  sendButtonTemplateSelector: string
) {
  if (toolbar.querySelector("[data-trix-send-button]")) {
    return;
  }

  const buttonRow = toolbar.querySelector<HTMLElement>(".trix-button-row");
  if (!buttonRow) {
    return;
  }

  const container = editor.parentElement;
  if (!container) return;

  // Check if template exists (for reference), but create button programmatically
  // React doesn't populate template.content immediately, so we create the button directly
  const template = container.querySelector<HTMLTemplateElement>(
    sendButtonTemplateSelector
  );

  if (!template) {
    return;
  }

  // Create the button element programmatically since React doesn't populate template.content immediately
  // Only show on mobile - check here as well to be safe
  const isMobile =
    /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
      navigator.userAgent
    ) ||
    (typeof window !== "undefined" &&
      window.matchMedia("(max-width: 768px)").matches);

  if (!isMobile) {
    return;
  }

  const buttonElement = document.createElement("button");
  buttonElement.type = "submit";
  buttonElement.className =
    "bg-teal-600 hover:bg-teal-700 text-white font-medium p-2 rounded-full transition-colors flex items-center justify-center shadow-sm hover:shadow-md cursor-pointer";
  buttonElement.setAttribute("data-trix-send-button", "true");

  // Create and append the SVG icon only (no text)
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "w-4 h-4");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("viewBox", "0 0 24 24");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("stroke-linecap", "round");
  path.setAttribute("stroke-linejoin", "round");
  path.setAttribute("stroke-width", "2");
  path.setAttribute("d", "M12 19l9 2-9-18-9 18 9-2zm0 0v-8");
  svg.appendChild(path);

  buttonElement.appendChild(svg);

  if (buttonElement) {
    // Ensure the button submits the form
    // Find the form that contains the editor
    let form = editor.closest("form");
    if (!form) {
      // Fallback: look for form in parent elements
      let parent: HTMLElement | null = editor.parentElement;
      while (parent && !form) {
        if (parent.tagName === "FORM") {
          form = parent as HTMLFormElement;
        } else {
          parent = parent.parentElement;
        }
      }
    }

    if (form) {
      buttonElement.addEventListener("click", (event) => {
        event.preventDefault();
        // Trigger form submission
        const submitEvent = new Event("submit", {
          bubbles: true,
          cancelable: true,
        });
        form!.dispatchEvent(submitEvent);
      });
    }

    buttonRow.appendChild(buttonElement);
  }
}

// --- Link handling (adapted from utils/link_handler.js) ---

function isUrl(text: string): boolean {
  const hasProtocol =
    text.startsWith("http://") ||
    text.startsWith("https://") ||
    text.startsWith("//");
  const hasDomainLikePattern =
    text.includes(".") &&
    text.length > 3 &&
    !!text.match(/[a-zA-Z0-9]+\.[a-zA-Z0-9]/);
  const hasUrlPatterns =
    text.includes("/") || text.includes("?") || text.includes("#");

  return hasProtocol || hasDomainLikePattern || hasUrlPatterns;
}

function attachPasteListener(editorElement: HTMLElement) {
  editorElement.addEventListener(
    "paste",
    (event: ClipboardEvent) => {
      handlePaste(event, editorElement);
    },
    true
  );
}

function handlePaste(event: ClipboardEvent, editorElement: HTMLElement) {
  const editorElementWithTrix = editorElement as unknown as {
    editor?: import("../types/trix").TrixEditor;
  };
  if (!editorElementWithTrix || !editorElementWithTrix.editor) return;

  const editor = editorElementWithTrix.editor;
  const selection = editor.getSelectedRange();

  if (!selection || selection[0] === selection[1]) {
    return;
  }

  const legacyClipboardData = (
    window as unknown as { clipboardData?: DataTransfer }
  ).clipboardData;
  const clipboardData = event.clipboardData || legacyClipboardData;
  if (!clipboardData) {
    return;
  }

  let pastedText = clipboardData.getData("text/plain");
  let pastedUrl: string | null = null;

  const htmlData = clipboardData.getData("text/html");
  if (htmlData) {
    const tempDiv = document.createElement("div");
    tempDiv.innerHTML = htmlData;
    const linkElement = tempDiv.querySelector<HTMLAnchorElement>("a[href]");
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
  const looksLikeUrl = isUrl(trimmedPasted);

  if (!looksLikeUrl) {
    return;
  }

  const documentModel = editor.getDocument();
  const selectedText = documentModel
    .toString()
    .substring(selection[0], selection[1]);

  if (!selectedText || !selectedText.trim()) {
    return;
  }

  event.preventDefault();
  event.stopPropagation();

  let formattedUrl = trimmedPasted;
  if (!formattedUrl.match(/^https?:\/\//)) {
    formattedUrl = `https://${formattedUrl}`;
  }

  editor.setSelectedRange(selection);
  editor.activateAttribute?.("href", formattedUrl);

  const endPos = selection[1];
  editor.setSelectedRange([endPos, endPos]);
  (editorElement as HTMLElement).focus();
}

function escapeHtml(text: string): string {
  const div = document.createElement("div");
  div.textContent = text;
  return div.innerHTML;
}

function captureLinkInfo(editorElement: HTMLElement): {
  href: string | null;
  selectedText: string;
} {
  const result = { href: null as string | null, selectedText: "" };
  const editorElementWithTrix = editorElement as unknown as {
    editor?: import("../types/trix").TrixEditor;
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
        startNode: Node | null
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

function applyLink(
  editorElement: HTMLElement,
  url: string,
  linkText: string,
  originalSelectedText: string
) {
  const editorElementWithTrix = editorElement as unknown as {
    editor?: import("../types/trix").TrixEditor;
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

function showLinkPopover(
  editorElement: HTMLElement,
  button: HTMLElement,
  toolbar: HTMLElement,
  preCaptured?: { href: string | null; selectedText: string }
) {
  const editorElementWithTrix = editorElement as unknown as {
    editor?: import("../types/trix").TrixEditor;
  };
  if (!editorElementWithTrix || !editorElementWithTrix.editor) return;

  const existingPopover = document.querySelector<HTMLElement>(
    "[data-trix-link-popover]"
  );
  if (existingPopover) {
    existingPopover.remove();
  }

  const buttonRect = button.getBoundingClientRect();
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
    "w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-500 focus:border-transparent";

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

  const buttonContainer = document.createElement("div");
  buttonContainer.className = "flex gap-2 mt-3";

  const linkButton = document.createElement("button");
  linkButton.textContent = href ? "Update Link" : "Add Link";
  linkButton.className =
    "bg-teal-600 hover:bg-teal-700 text-white font-medium py-1.5 px-4 rounded-md transition-colors text-sm";

  const cancelButton = document.createElement("button");
  cancelButton.textContent = "Cancel";
  cancelButton.className =
    "bg-gray-100 hover:bg-gray-200 text-gray-700 font-medium py-1.5 px-4 rounded-md transition-colors text-sm";

  linkButton.addEventListener("click", () => {
    applyLink(editorElement, urlInput.value, textInput.value, selectedText);
    popover.remove();
  });

  cancelButton.addEventListener("click", () => {
    popover.remove();
  });

  if (href) {
    const unlinkButton = document.createElement("button");
    unlinkButton.textContent = "Unlink";
    unlinkButton.className =
      "bg-gray-200 hover:bg-gray-300 text-gray-700 font-medium py-1.5 px-4 rounded-md transition-colors text-sm";
    unlinkButton.addEventListener("click", () => {
      editorElementWithTrix.editor?.deactivateAttribute?.("href");
      popover.remove();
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

  // Position the popover relative to the toolbar button (similar to LinkHandler)
  requestAnimationFrame(() => {
    const popoverRect = popover.getBoundingClientRect();
    const viewportHeight = window.innerHeight;
    const viewportWidth = window.innerWidth;
    const margin = 8;

    let top = buttonRect.top - popoverRect.height - 8;
    let left = buttonRect.left;

    if (left + popoverRect.width > viewportWidth - margin) {
      left = viewportWidth - popoverRect.width - margin;
    } else if (left < margin) {
      left = margin;
    }

    if (top < margin) {
      top = buttonRect.bottom + 8;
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

  const clickOutside = (e: MouseEvent) => {
    if (
      !popover.contains(e.target as Node) &&
      !button.contains(e.target as Node)
    ) {
      popover.remove();
      document.removeEventListener("click", clickOutside);
    }
  };

  setTimeout(() => {
    document.addEventListener("click", clickOutside);
  }, 0);
}

export const useTrixToolbar = (options: UseTrixToolbarOptions) => {
  const {
    editorRef,
    sendButtonTemplateSelector = "[data-trix-send-button-template]",
  } = options;

  useEffect(() => {
    const editor = editorRef.current as HTMLElement | null;
    if (!editor) return;

    const setupToolbar = () => {
      const toolbar = findToolbar(editor);
      if (!toolbar) return;

      // Icons and toolbar cleanup
      replaceIconsInToolbar(toolbar, (button) => {
        // Link button callback - setup custom popover
        let preCaptured: { href: string | null; selectedText: string } | null =
          null;

        button.addEventListener(
          "mousedown",
          () => {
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
      hideDefaultLinkDialog(toolbar);
      if (sendButtonTemplateSelector) {
        injectSendButton(editor, toolbar, sendButtonTemplateSelector);
      }

      // Link paste handler
      attachPasteListener(editor);
    };

    const editorWithTrix = editor as unknown as { editor?: unknown };
    if (editorWithTrix && editorWithTrix.editor) {
      // Editor already initialized
      setTimeout(setupToolbar, 50);
    } else {
      const onInit = () => {
        setTimeout(setupToolbar, 50);
      };
      editor.addEventListener("trix-initialize", onInit, { once: true });
      return () => {
        editor.removeEventListener("trix-initialize", onInit as EventListener);
      };
    }

    // No explicit cleanup for toolbar modifications; they are tied to the editor's lifecycle
  }, [editorRef, sendButtonTemplateSelector]);
};
