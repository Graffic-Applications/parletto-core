import type { TrixEditorElement } from "../types/trix";
import { insertLinkedUrl } from "./trixAutoLink";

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

export function handlePaste(
  event: ClipboardEvent,
  editorElement: HTMLElement
): void {
  const editorElementWithTrix = editorElement as unknown as {
    editor?: TrixEditorElement["editor"];
  };
  if (!editorElementWithTrix || !editorElementWithTrix.editor) return;

  const editor = editorElementWithTrix.editor;
  const selection = editor.getSelectedRange();
  if (!selection) return;

  const legacyClipboardData = (
    window as unknown as { clipboardData?: DataTransfer }
  ).clipboardData;
  const clipboardData = event.clipboardData || legacyClipboardData;
  if (!clipboardData) {
    return;
  }

  // Nothing selected: a pasted bare URL is inserted as a link (GH #16).
  if (selection[0] === selection[1]) {
    if (insertLinkedUrl(editor, clipboardData.getData("text/plain"))) {
      event.preventDefault();
      event.stopPropagation();
    }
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

export function attachPasteListener(editorElement: HTMLElement): void {
  editorElement.addEventListener(
    "paste",
    (event: ClipboardEvent) => {
      handlePaste(event, editorElement);
    },
    true
  );
}

