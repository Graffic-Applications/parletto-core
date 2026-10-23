import type { TrixEditorElement } from "../types/trix";

/**
 * Remove trailing artifacts produced by Trix such as <!--block-->, trailing <br>,
 * and empty trailing block elements while preserving intentional mid-content breaks.
 */
export function trimTrixHtml(html: string): string {
  if (typeof html !== "string") return html;
  const wrapper = document.createElement("div");
  wrapper.innerHTML = html;

  // Preserve content of <pre> and <code> blocks to prevent whitespace normalization
  const codeBlockMap = new Map<Element, string>();
  const preElements = wrapper.querySelectorAll("pre, code");
  preElements.forEach((el) => {
    codeBlockMap.set(el, el.innerHTML);
  });

  // Drop Trix HTML comments (e.g., <!--block-->)
  const comments: Comment[] = [];
  const iterator = document.createNodeIterator(
    wrapper,
    NodeFilter.SHOW_COMMENT
  );
  let node: Comment | null;
  while ((node = iterator.nextNode() as Comment | null)) {
    comments.push(node);
  }
  comments.forEach((c) => c.parentNode?.removeChild(c));

  // Remove trailing <br> and empty trailing blocks in the last element
  const trimTrailingBreaks = (element: Element | null) => {
    if (!element) return;
    while (element.lastChild) {
      const n = element.lastChild as ChildNode & {
        tagName?: string;
        nodeValue?: string | null;
        textContent?: string | null;
      };
      if (n.nodeType === Node.ELEMENT_NODE && n.tagName === "BR") {
        element.removeChild(n);
        continue;
      }
      if (
        n.nodeType === Node.TEXT_NODE &&
        !(n.nodeValue ?? "").replace(/\u00a0/g, " ").trim()
      ) {
        element.removeChild(n);
        continue;
      }
      if (
        n.nodeType === Node.ELEMENT_NODE &&
        (n.tagName === "DIV" || n.tagName === "P") &&
        (n.textContent ?? "").replace(/\u00a0/g, " ").trim() === ""
      ) {
        element.removeChild(n);
        continue;
      }
      break;
    }
  };

  trimTrailingBreaks(wrapper.lastElementChild ?? wrapper);

  // Restore original content of <pre> and <code> blocks to preserve newlines
  codeBlockMap.forEach((originalContent, element) => {
    if (wrapper.contains(element)) {
      element.innerHTML = originalContent;
    }
  });

  return wrapper.innerHTML.replace(/\s+$/g, "");
}

export const PENDING_UPLOAD_MESSAGE =
  "Wait for your upload to finish before sending.";

/**
 * True if the editor holds an attachment whose upload hasn't finished yet
 * (a file with no url/sgid). Trix drops pending attachments from the hidden
 * input, so sending now would lose the file or save a broken image.
 */
export function hasPendingAttachments(
  contentElement: HTMLElement | null | undefined
): boolean {
  if (!contentElement || contentElement.tagName !== "TRIX-EDITOR") return false;

  const attachments =
    (contentElement as TrixEditorElement).editor
      ?.getDocument()
      .getAttachments?.() ?? [];
  const pending = attachments.some((attachment) => {
    if (attachment.isPending) return attachment.isPending();
    const attrs = attachment.getAttributes();
    return !!attachment.file && !attrs.url && !attrs.sgid;
  });
  if (pending) return true;

  // Trix marks pending attachment figures as non-serializable.
  return !!contentElement.querySelector(
    'figure[data-trix-attachment][data-trix-serialize="false"]'
  );
}

/**
 * Resolve once Trix has written the latest keystroke to the hidden input.
 * Trix updates its document on `beforeinput` but renders and syncs the
 * hidden input on the next animation frame. An Enter pressed within that
 * frame would read the value from before the last keystroke (PCORE-117).
 * Trix queued its frame first, so it has run by the time ours does.
 */
export function waitForEditorSync(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

export interface BuildTrimmedSubmissionOptions {
  form: HTMLFormElement;
  contentElement?: HTMLElement | null;
}

export interface BuildTrimmedSubmissionResult {
  content: string;
  formData: FormData;
  trimmedHtml: string;
  isBlank: boolean;
  /** An attachment is still uploading; callers must not submit. */
  hasPendingUploads: boolean;
}

/**
 * Build FormData with trimmed content.
 * Returns { content, formData, trimmedHtml, isBlank, hasPendingUploads } where content is plain text for validation/UX checks.
 */
export function buildTrimmedSubmission({
  form,
  contentElement,
}: BuildTrimmedSubmissionOptions): BuildTrimmedSubmissionResult {
  const formData = new FormData(form);
  let content = "";
  let trimmedHtml = "";

  if (contentElement && contentElement.tagName === "TRIX-EDITOR") {
    const trixElement = contentElement as TrixEditorElement;
    const plainTextRaw = trixElement.editor?.getDocument().toString() ?? "";
    const plainText = plainTextRaw.trim();
    const hiddenInput = form.querySelector(
      'input[name="message[content]"]'
    ) as HTMLInputElement | null;
    const rawHtmlFromHidden = hiddenInput?.value ?? "";
    const rawHtmlFromEditor = contentElement.innerHTML ?? "";
    // Prefer hidden input if populated (closest to what will be submitted by default),
    // otherwise fall back to editor's live HTML.
    const rawHtml =
      rawHtmlFromHidden && rawHtmlFromHidden.length > 0
        ? rawHtmlFromHidden
        : rawHtmlFromEditor;
    trimmedHtml = trimTrixHtml(rawHtml);
    if (hiddenInput) hiddenInput.value = trimmedHtml;
    formData.set("message[content]", trimmedHtml);
    content = plainText;
  } else {
    const raw = (formData.get("message[content]") ?? "").toString();
    const trimmed = raw.trim();
    trimmedHtml = trimmed;
    formData.set("message[content]", trimmedHtml);
    content = trimmed;
  }

  // Derive visible text from HTML as secondary signal
  const textProbeWrapper = document.createElement("div");
  textProbeWrapper.innerHTML = trimmedHtml || "";
  const htmlText = (textProbeWrapper.textContent ?? "")
    .replace(/\u00a0/g, " ")
    .trim();

  // Check if HTML contains attachments (figure elements with data-trix-attachment attribute)
  let hasAttachments = false;
  if (trimmedHtml) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(trimmedHtml, "text/html");
    const attachmentFigures = doc.querySelectorAll(
      "figure[data-trix-attachment]"
    );
    hasAttachments =
      attachmentFigures.length > 0 ||
      trimmedHtml.includes("data-trix-attachment");
  }

  // Content is blank only if there's no text AND no attachments
  const isBlank =
    (content || "").trim() === "" && htmlText === "" && !hasAttachments;

  const hasPendingUploads = hasPendingAttachments(contentElement);

  return { content, formData, trimmedHtml, isBlank, hasPendingUploads };
}
