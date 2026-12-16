// Elements that start and end a line of their own
const BLOCKS = new Set([
  "div",
  "p",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "ul",
  "ol",
  "li",
  "blockquote",
  "pre",
]);

// Attachments (files, images, link previews) aren't the message's text
const SKIPPED = new Set(["figure", "img", "script", "style", "template"]);

/**
 * A message's text as it reads on screen, for "Copy text": mentions as
 * "@Name", a line per paragraph or list item and <br> as a line break,
 * without markup or attachments. Parsed where nothing in it can run.
 */
export function messagePlainText(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  let out = "";
  const endLine = () => {
    if (out && !out.endsWith("\n")) out += "\n";
  };

  const walk = (node: Node, inPre: boolean) => {
    let itemNumber = 0;
    node.childNodes.forEach((child) => {
      if (child.nodeType === Node.TEXT_NODE) {
        const text = child.textContent ?? "";
        if (inPre) {
          out += text;
        } else {
          // Whitespace collapses as the browser shows it
          const collapsed = text.replace(/\s+/g, " ");
          out += !out || out.endsWith("\n") ? collapsed.trimStart() : collapsed;
        }
        return;
      }
      if (child.nodeType !== Node.ELEMENT_NODE) return;
      const tag = (child as Element).tagName.toLowerCase();
      if (tag === "br") {
        out += "\n";
        return;
      }
      if (SKIPPED.has(tag)) return;
      const block = BLOCKS.has(tag);
      if (block) endLine();
      if (tag === "li") {
        itemNumber += 1;
        out += node.nodeName.toLowerCase() === "ol" ? `${itemNumber}. ` : "- ";
      }
      walk(child, inPre || tag === "pre");
      if (block) endLine();
    });
  };

  walk(doc.body, false);
  return out
    .split("\n")
    .map((line) => line.trimEnd())
    .join("\n")
    .trim();
}
