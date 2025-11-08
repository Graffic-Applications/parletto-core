// Utilities for preparing message submissions consistently across controllers

// Remove trailing artifacts produced by Trix such as <!--block-->, trailing <br>,
// and empty trailing block elements while preserving intentional mid-content breaks.
export function trimTrixHtml(html) {
  if (typeof html !== "string") return html;
  const wrapper = document.createElement("div");
  wrapper.innerHTML = html;

  // Drop Trix HTML comments (e.g., <!--block-->)
  const comments = [];
  const iterator = document.createNodeIterator(
    wrapper,
    NodeFilter.SHOW_COMMENT
  );
  let node;
  while ((node = iterator.nextNode())) comments.push(node);
  comments.forEach((c) => c.parentNode && c.parentNode.removeChild(c));

  // Remove trailing <br> and empty trailing blocks in the last element
  const trimTrailingBreaks = (element) => {
    if (!element) return;
    while (element.lastChild) {
      const n = element.lastChild;
      if (n.nodeType === 1 && n.tagName === "BR") {
        element.removeChild(n);
        continue;
      }
      if (n.nodeType === 3 && !n.nodeValue.replace(/\u00a0/g, " ").trim()) {
        element.removeChild(n);
        continue;
      }
      if (
        n.nodeType === 1 &&
        (n.tagName === "DIV" || n.tagName === "P") &&
        n.textContent.replace(/\u00a0/g, " ").trim() === ""
      ) {
        element.removeChild(n);
        continue;
      }
      break;
    }
  };

  trimTrailingBreaks(wrapper.lastElementChild || wrapper);
  return wrapper.innerHTML.replace(/\s+$/g, "");
}

// Build FormData with trimmed content. Returns { content, formData } where
// content is plain text for validation/UX checks.
export function buildTrimmedSubmission({ form, contentElement }) {
  let formData = new FormData(form);
  let content = "";
  let trimmedHtml = "";
  let rawHtml = "";
  let rawHtmlFromHidden = "";
  let rawHtmlFromEditor = "";

  if (contentElement && contentElement.tagName === "TRIX-EDITOR") {
    const plainTextRaw = contentElement.editor.getDocument().toString();
    const plainText = plainTextRaw.trim();
    const hiddenInput = form.querySelector('input[name="message[content]"]');
    rawHtmlFromHidden = hiddenInput ? hiddenInput.value || "" : "";
    rawHtmlFromEditor = contentElement.innerHTML || "";
    // Prefer hidden input if populated (closest to what will be submitted by default),
    // otherwise fall back to editor's live HTML.
    rawHtml =
      rawHtmlFromHidden && rawHtmlFromHidden.length > 0
        ? rawHtmlFromHidden
        : rawHtmlFromEditor;
    
    console.log("[MESSAGE_SUBMISSION] rawHtmlFromHidden length:", rawHtmlFromHidden.length);
    console.log("[MESSAGE_SUBMISSION] rawHtmlFromEditor length:", rawHtmlFromEditor.length);
    console.log("[MESSAGE_SUBMISSION] rawHtml length:", rawHtml.length);
    console.log("[MESSAGE_SUBMISSION] rawHtml preview (first 500 chars):", rawHtml.substring(0, 500));
    console.log("[MESSAGE_SUBMISSION] rawHtml includes 'data-trix-attachment':", rawHtml.includes("data-trix-attachment"));
    console.log("[MESSAGE_SUBMISSION] rawHtml includes 'sgid':", rawHtml.includes("sgid"));
    console.log("[MESSAGE_SUBMISSION] rawHtml includes 'action-text-attachment':", rawHtml.includes("action-text-attachment"));
    
    trimmedHtml = trimTrixHtml(rawHtml);
    console.log("[MESSAGE_SUBMISSION] trimmedHtml length:", trimmedHtml.length);
    console.log("[MESSAGE_SUBMISSION] trimmedHtml preview (first 500 chars):", trimmedHtml.substring(0, 500));
    console.log("[MESSAGE_SUBMISSION] trimmedHtml includes 'data-trix-attachment':", trimmedHtml.includes("data-trix-attachment"));
    console.log("[MESSAGE_SUBMISSION] trimmedHtml includes 'sgid':", trimmedHtml.includes("sgid"));
    
    if (hiddenInput) hiddenInput.value = trimmedHtml;
    formData.set("message[content]", trimmedHtml);
    content = plainText;
  } else {
    const raw = (formData.get("message[content]") || "").toString();
    const trimmed = raw.trim();
    trimmedHtml = trimmed;
    formData.set("message[content]", trimmedHtml);
    content = trimmed;
  }

  // Derive visible text from HTML as secondary signal
  const textProbeWrapper = document.createElement("div");
  textProbeWrapper.innerHTML = trimmedHtml || "";
  const htmlText = (textProbeWrapper.textContent || "")
    .replace(/\u00a0/g, " ")
    .trim();

  // Check if HTML contains attachments (figure elements with data-trix-attachment attribute)
  // Parse the HTML to look for actual figure elements with the attribute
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
    
    console.log("[MESSAGE_SUBMISSION] attachmentFigures found:", attachmentFigures.length);
    if (attachmentFigures.length > 0) {
      attachmentFigures.forEach((fig, idx) => {
        console.log(`[MESSAGE_SUBMISSION] attachment ${idx} HTML:`, fig.outerHTML.substring(0, 200));
        console.log(`[MESSAGE_SUBMISSION] attachment ${idx} data-trix-attachment:`, fig.getAttribute("data-trix-attachment"));
      });
    }
  }

  // Content is blank only if there's no text AND no attachments
  const isBlank =
    (content || "").trim() === "" && htmlText === "" && !hasAttachments;

  console.log("[MESSAGE_SUBMISSION] hasAttachments:", hasAttachments);
  console.log("[MESSAGE_SUBMISSION] isBlank:", isBlank);
  console.log("[MESSAGE_SUBMISSION] content length:", content.length);
  console.log("[MESSAGE_SUBMISSION] htmlText length:", htmlText.length);

  return { content, formData, trimmedHtml, isBlank };
}
