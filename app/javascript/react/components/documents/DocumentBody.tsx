import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MessageSquarePlus } from "lucide-react";
import type { DocumentCommentThread } from "../../types";
import {
  anchorOfRange,
  DocumentAnchor,
  HIGHLIGHT_CLASS,
  highlightRange,
} from "../../lib/utils/documentAnchors";

interface DocumentBodyProps {
  // The rendered body from the API, sanitized by the server
  html: string;
  // Highlighted: the open threads whose text is still there
  threads: DocumentCommentThread[];
  activeThreadId: number | null;
  onSelectThread: (threadId: number) => void;
  // Members only: the Comment button on selected text
  onComment?: (anchor: DocumentAnchor) => void;
}

interface Pending {
  anchor: DocumentAnchor;
  top: number;
  left: number;
}

// Kept for a moment after the selection goes, so a tap on the button,
// which clears the selection on a phone before its click, still has it
const CLEAR_DELAY_MS = 400;
const BUTTON_WIDTH = 116;

/**
 * A document as read, with its comment threads highlighted in its text
 * (stronger for the open one, or on hover), as in Google Docs. Clicking a
 * highlight opens its thread. Selecting text shows a Comment button under
 * the selection, clear of the browser's own selection menu above it: on a
 * phone, a long press selects and the button is the second tap.
 */
export const DocumentBody: React.FC<DocumentBodyProps> = ({
  html,
  threads,
  activeThreadId,
  onSelectThread,
  onComment,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const pendingRef = useRef<Pending | null>(null);
  pendingRef.current = pending;

  // Rendered by hand, so the highlights can be put in the text
  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    container.innerHTML = html;
    for (const thread of threads) {
      if (!thread.anchored || thread.resolved) continue;
      const marks = highlightRange(container, thread.start_offset, thread.end_offset, thread.id);
      if (thread.id === activeThreadId) marks.forEach((mark) => mark.classList.add("is-active"));
    }
  }, [html, threads, activeThreadId]);

  // The open thread's highlight scrolls into view
  useEffect(() => {
    if (activeThreadId === null) return;
    containerRef.current
      ?.querySelector(`mark[data-thread-id="${activeThreadId}"]`)
      ?.scrollIntoView?.({ block: "nearest" });
  }, [activeThreadId]);

  useEffect(() => {
    if (!onComment) return;
    let clearTimer: number | undefined;
    const update = () => {
      const container = containerRef.current;
      const selection = window.getSelection();
      const range = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;
      const anchor = container && range ? anchorOfRange(container, range) : null;
      window.clearTimeout(clearTimer);
      if (!anchor || !range) {
        clearTimer = window.setTimeout(() => setPending(null), CLEAR_DELAY_MS);
        return;
      }
      const rect = range.getBoundingClientRect();
      const left = Math.min(
        Math.max(8, rect.left + rect.width / 2 - BUTTON_WIDTH / 2),
        window.innerWidth - BUTTON_WIDTH - 8
      );
      setPending({ anchor, top: rect.bottom + 8, left });
    };
    document.addEventListener("selectionchange", update);
    // The button follows the text as it scrolls
    window.addEventListener("scroll", update, true);
    return () => {
      window.clearTimeout(clearTimer);
      document.removeEventListener("selectionchange", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [onComment]);

  const comment = () => {
    const current = pendingRef.current;
    if (!current || !onComment) return;
    onComment(current.anchor);
    setPending(null);
    window.getSelection()?.removeAllRanges();
  };

  return (
    <>
      <div
        ref={containerRef}
        data-testid="document-body"
        className="prose prose-sm max-w-none document-body"
        onClick={(event) => {
          const mark = (event.target as HTMLElement).closest?.(`mark.${HIGHLIGHT_CLASS}`);
          const id = Number((mark as HTMLElement | null)?.dataset.threadId);
          // Not when the click ends a selection
          if (id && window.getSelection()?.isCollapsed !== false) onSelectThread(id);
        }}
      />
      {pending &&
        createPortal(
          <button
            type="button"
            data-testid="document-comment-button"
            // Keeps the selection on a computer
            onMouseDown={(event) => event.preventDefault()}
            onClick={comment}
            style={{ top: pending.top, left: pending.left, width: BUTTON_WIDTH }}
            className="fixed z-50 flex h-11 items-center justify-center gap-1.5 rounded-full bg-gray-900 px-3 text-sm font-medium text-white shadow-lg hover:bg-gray-800 focus:outline-none focus:ring-2 focus:ring-yellow-400"
          >
            <MessageSquarePlus className="w-4 h-4" aria-hidden />
            Comment
          </button>,
          document.body
        )}
    </>
  );
};
