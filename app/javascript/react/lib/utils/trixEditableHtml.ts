import { parseHtmlInert } from "./inertHtml";

/**
 * Server-rendered rich text as Trix should load it: without Action Text's
 * <div class="trix-content"> layout, and without the line breaks and
 * indentation between tags that the layout and attachment partials add.
 * Trix can read those as text and save them as &nbsp; around the content.
 * Text in a <pre> keeps its whitespace.
 */
export function trixEditableHtml(html: string): string {
  const body = parseHtmlInert(html);
  const root =
    body.children.length === 1 &&
    body.firstElementChild?.classList.contains("trix-content")
      ? body.firstElementChild
      : body;

  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const formatting: Text[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node as Text;
    if (/^\s*\n\s*$/.test(text.data) && !text.parentElement?.closest("pre"))
      formatting.push(text);
  }
  formatting.forEach((text) => text.remove());

  return root.innerHTML;
}
