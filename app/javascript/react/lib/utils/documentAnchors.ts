// Comment anchors in a channel document's rendered body: offsets into the
// container's textContent, in UTF-16 code units, as the server counts them
// (DocumentText).

export interface DocumentAnchor {
  quoted_text: string;
  start_offset: number;
  end_offset: number;
}

export const HIGHLIGHT_CLASS = "document-comment-highlight";

// The anchor of +range+ inside +container+, or null when it's empty or
// reaches outside it. A Range's toString is its Text nodes' data, the same
// characters textContent counts.
export const anchorOfRange = (
  container: HTMLElement,
  range: Range
): DocumentAnchor | null => {
  if (
    range.collapsed ||
    !container.contains(range.startContainer) ||
    !container.contains(range.endContainer)
  )
    return null;
  const before = document.createRange();
  before.setStart(container, 0);
  before.setEnd(range.startContainer, range.startOffset);
  const start = before.toString().length;
  const quoted = range.toString();
  if (!quoted.trim()) return null;
  return {
    quoted_text: quoted,
    start_offset: start,
    end_offset: start + quoted.length,
  };
};

const textNodes = (container: HTMLElement): Text[] => {
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);
  return nodes;
};

// Wraps [start, end) of the container's text in <mark>s, one per text node
// it crosses, each with the thread's id. Returns the marks.
export const highlightRange = (
  container: HTMLElement,
  start: number,
  end: number,
  threadId: number
): HTMLElement[] => {
  const marks: HTMLElement[] = [];
  let offset = 0;
  for (const node of textNodes(container)) {
    const length = node.data.length;
    const from = Math.max(start, offset);
    const to = Math.min(end, offset + length);
    if (from < to && node.data.slice(from - offset, to - offset).trim()) {
      let target = node;
      if (from > offset) target = target.splitText(from - offset);
      if (to < offset + length) target.splitText(to - from);
      const mark = document.createElement("mark");
      mark.className = HIGHLIGHT_CLASS;
      mark.dataset.threadId = String(threadId);
      target.parentNode?.insertBefore(mark, target);
      mark.appendChild(target);
      marks.push(mark);
    }
    offset += length;
    if (offset >= end) break;
  }
  return marks;
};
