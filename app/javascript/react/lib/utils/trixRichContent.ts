/**
 * Images from the keyboard (Gboard's GIFs, stickers, Emoji Kitchen and its
 * clipboard strip), pasted or dropped into the composer, go in as attachments
 * and upload like a picked file (useTrixFileUpload).
 *
 * A browser hands such content to the page as a paste, a drop or a
 * beforeinput (insertFromPaste, insertReplacementText, ...) whose
 * DataTransfer holds either the file or only HTML with an <img> pointing at
 * it. Trix attaches a lone file but turns the <img> into a remote picture
 * that never uploads, and with HTML next to the file it may take the HTML.
 * Anything with words in it stays Trix's, so text from voice typing,
 * autocorrect and the clipboard is inserted the way it always was.
 *
 * The Android app's web view gets keyboard images from the system rather
 * than from Chromium (ParlettoWebView.java) and passes them in as a
 * "parletto:keyboard-image" window event.
 */
import { toast } from "sonner";
import type { TrixEditorElement } from "../types/trix";
import { parseHtmlInert } from "./inertHtml";

export const KEYBOARD_IMAGE_EVENT = "parletto:keyboard-image";

export type RichContent =
  | { kind: "files"; files: File[] }
  | { kind: "images"; urls: string[] };

// beforeinput types that can carry a DataTransfer with an image
const RICH_INPUT_TYPES = new Set([
  "insertFromPaste",
  "insertFromPasteAsQuotation",
  "insertFromDrop",
  "insertReplacementText",
  "insertText",
]);

const EXTENSIONS: Record<string, string> = {
  "image/gif": "gif",
  "image/png": "png",
  "image/webp": "webp",
  "image/jpeg": "jpg",
  "image/avif": "avif",
  "image/heic": "heic",
};

let pastedCount = 0;

function isSingleUrl(text: string): boolean {
  return /^(https?:|data:|blob:|content:)\S+$/i.test(text);
}

function filesOf(dataTransfer: DataTransfer): File[] {
  const files = Array.from(dataTransfer.files || []);
  if (files.length) return files;
  return Array.from(dataTransfer.items || [])
    .filter((item) => item.kind === "file")
    .map((item) => item.getAsFile())
    .filter((file): file is File => !!file);
}

/**
 * The images a paste, drop or input carries, or null when it is text (or
 * nothing) and Trix should insert it as usual. A link next to the image (the
 * GIF's own address) doesn't count as text; any other words do, which keeps
 * e.g. an Office paste (text plus a picture of it) as text.
 */
export function richContentOf(
  dataTransfer: DataTransfer | null | undefined
): RichContent | null {
  if (!dataTransfer) return null;
  const types = Array.from(dataTransfer.types || []);
  // Text dragged within the editor, or Trix's own copy
  if (types.some((type) => type.startsWith("application/x-trix"))) return null;

  const html = dataTransfer.getData("text/html");
  const body = html ? parseHtmlInert(html) : null;
  if (body && (body.textContent || "").trim()) return null;
  const text = (dataTransfer.getData("text/plain") || "").trim();
  if (text && !isSingleUrl(text)) return null;

  const files = filesOf(dataTransfer);
  if (files.length) return { kind: "files", files };

  const urls = Array.from(body?.querySelectorAll("img") || [])
    .map((img) => img.getAttribute("src") || "")
    .filter((src) => /^(https?:|data:image\/|blob:)/i.test(src));
  if (urls.length) return { kind: "images", urls };
  return null;
}

/** A file with a name, so the attachment and the upload show one. */
function named(file: File | Blob, fallbackType = ""): File {
  const type = file.type || fallbackType;
  const name = (file as File).name;
  if (name && /\.\w+$/.test(name)) {
    return file instanceof File ? file : new File([file], name, { type });
  }
  const extension = EXTENSIONS[type] || type.split("/")[1] || "bin";
  return new File([file], `pasted-image-${++pastedCount}.${extension}`, {
    type,
  });
}

function typeFromUrl(url: string): string {
  const extension = url.split(/[?#]/)[0].split(".").pop()?.toLowerCase();
  const found = Object.entries(EXTENSIONS).find(
    ([, ext]) => ext === extension || (ext === "jpg" && extension === "jpeg")
  );
  return found ? found[0] : "";
}

/**
 * Downloads the image at a URL (another site's, a data: or a blob: URL) as a
 * file. Other sites' images load without the user's cookies, and only when
 * that site allows it (CORS); the GIF services Gboard uses do.
 */
export async function fileFromImageUrl(url: string): Promise<File> {
  const response = await fetch(url, { credentials: "omit" });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const blob = await response.blob();
  const type = blob.type || typeFromUrl(url);
  if (!type.startsWith("image/")) throw new Error("Not an image");
  const name = url.startsWith("http")
    ? decodeURIComponent(url.split(/[?#]/)[0].split("/").pop() || "")
    : "";
  return named(name ? new File([blob], name, { type }) : blob, type);
}

/** A keyboard image from the Android app (base64 bytes) as a file. */
export function fileFromBase64(data: string, mimeType: string): File {
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return named(new Blob([bytes], { type: mimeType }), mimeType);
}

function insertFiles(editorElement: TrixEditorElement, files: File[]): void {
  const editor = editorElement.editor;
  if (!editor?.insertFiles || !files.length) return;
  editor.insertFiles(files.map((file) => named(file)));
}

/** Puts the content in the editor at the caret: files now, URLs once loaded. */
export async function insertRichContent(
  editorElement: TrixEditorElement,
  content: RichContent
): Promise<void> {
  if (content.kind === "files") {
    insertFiles(editorElement, content.files);
    return;
  }
  const results = await Promise.allSettled(content.urls.map(fileFromImageUrl));
  const files = results
    .filter(
      (result): result is PromiseFulfilledResult<File> =>
        result.status === "fulfilled"
    )
    .map((result) => result.value);
  insertFiles(editorElement, files);
  if (files.length < content.urls.length) {
    toast.error("Couldn't add the image. Save it and attach it instead.");
  }
}

/**
 * Handles pastes, drops and inputs that carry images, before Trix does (on
 * the editor in the capture phase). Returns the cleanup.
 */
export function attachRichContentListener(
  editorElement: TrixEditorElement
): () => void {
  const take = (event: Event, content: RichContent | null) => {
    if (!content) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    void insertRichContent(editorElement, content);
  };

  const onPaste = (event: ClipboardEvent) =>
    take(event, richContentOf(event.clipboardData));

  // Trix attaches dropped files itself, where they are dropped; an image
  // dragged from another page has only its HTML and URL
  const onDrop = (event: DragEvent) => {
    const content = richContentOf(event.dataTransfer);
    if (content?.kind === "images") take(event, content);
  };

  const onBeforeInput = (event: InputEvent) => {
    if (!RICH_INPUT_TYPES.has(event.inputType)) return;
    take(event, richContentOf(event.dataTransfer));
  };

  editorElement.addEventListener("paste", onPaste, true);
  editorElement.addEventListener("drop", onDrop, true);
  editorElement.addEventListener("beforeinput", onBeforeInput, true);
  ensureKeyboardImageListener();
  return () => {
    editorElement.removeEventListener("paste", onPaste, true);
    editorElement.removeEventListener("drop", onDrop, true);
    editorElement.removeEventListener("beforeinput", onBeforeInput, true);
  };
}

interface KeyboardImageDetail {
  mimeType?: string;
  data?: string;
  error?: string;
}

/** The composer an image from the keyboard goes in: the focused one. */
function focusedComposer(): TrixEditorElement | null {
  const active = document.activeElement;
  const editor = active?.closest?.("trix-editor") as TrixEditorElement | null;
  return editor?.editor ? editor : null;
}

export function handleKeyboardImage(detail: KeyboardImageDetail): void {
  const editor = focusedComposer();
  if (!editor) {
    toast.error("Images from the keyboard can only go in a message.");
    return;
  }
  if (detail.error === "too-large") {
    toast.error("That image is too large to send.");
    return;
  }
  if (!detail.data || !detail.mimeType) {
    toast.error("Couldn't add the image from the keyboard.");
    return;
  }
  insertFiles(editor, [fileFromBase64(detail.data, detail.mimeType)]);
}

let keyboardImageListening = false;

function ensureKeyboardImageListener(): void {
  if (keyboardImageListening) return;
  keyboardImageListening = true;
  window.addEventListener(KEYBOARD_IMAGE_EVENT, (event: Event) => {
    handleKeyboardImage(
      ((event as CustomEvent).detail || {}) as KeyboardImageDetail
    );
  });
}
