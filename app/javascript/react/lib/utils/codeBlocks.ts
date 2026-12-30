// Code blocks (``` in the composer, <pre> in the message) can be copied on
// their own, as in Slack (PCORE-908): a Copy button over each block on
// desktop, "Copy code" in the long-press sheet on a phone.

import { parseHtmlInert } from "./inertHtml";

/**
 * A code block's text as it reads: <br> (from HTML the API was given) as a
 * line break, without the newline Trix can leave at the end.
 */
export function codeBlockText(pre: Element): string {
  const clone = pre.cloneNode(true) as Element;
  clone.querySelectorAll("br").forEach((br) => br.replaceWith("\n"));
  return (clone.textContent ?? "").replace(/\n+$/, "");
}

/** The text of each code block in a message's HTML, empty ones left out. */
export function messageCodeBlocks(html: string): string[] {
  if (!html || !html.includes("<pre")) return [];
  return Array.from(parseHtmlInert(html).querySelectorAll("pre"))
    .map(codeBlockText)
    .filter((text) => text.trim() !== "");
}

/** A block's first line that has something on it, for the sheet's list. */
export function codeBlockLabel(text: string): string {
  return text.split("\n").find((line) => line.trim() !== "")?.trim() ?? "";
}
