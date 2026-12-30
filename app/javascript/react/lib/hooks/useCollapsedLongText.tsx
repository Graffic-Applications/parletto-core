import React, {
  RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { EXPAND_LONG_TEXT_EVENT } from "../utils/messageLinks";

/**
 * A very long message shows its first lines with a fade and "Show more",
 * as in Slack (PCORE-915), so one pasted wall of text doesn't push the
 * conversation off the screen. "Show less" folds it back. Whether it is
 * open is kept for this mounted message only, as in Slack.
 *
 * The limits are in rem, so they follow the Text size setting: about 20
 * lines of message text (480 px at the default size) collapse to about 12
 * (288 px). The clamp and fade are CSS, on [data-long-text="collapsed"]
 * (actiontext.css), whose max-height is LONG_TEXT_CLAMP_REM.
 */
export const LONG_TEXT_LIMIT_REM = 30;
export const LONG_TEXT_CLAMP_REM = 18;

export type LongTextState = "collapsed" | "expanded";

const rootFontSize = (): number =>
  parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;

/**
 * Measures the message's rendered content (its scrollHeight, so the text
 * hidden under the clamp counts too, code blocks and images included).
 * Returns the content's data-long-text value, undefined for a short
 * message, and its "Show more" / "Show less" button.
 */
export function useCollapsedLongText(
  contentRef: RefObject<HTMLElement | null>,
  contentHtml: string
): { state: LongTextState | undefined; toggle: React.ReactNode } {
  const [long, setLong] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const buttonRef = useRef<HTMLButtonElement | null>(null);

  const measure = useCallback(() => {
    const content = contentRef.current;
    // Deleted, or a poll: no text to fold
    setLong(
      !!content && content.scrollHeight > LONG_TEXT_LIMIT_REM * rootFontSize()
    );
  }, [contentRef]);

  // Before paint, so a long message never shows in full first. The content
  // element can come later (a blocked person's message, shown), so it is
  // compared on every render, but only measured when it or its HTML changed.
  const measuredRef = useRef<{
    content: HTMLElement | null;
    html: string;
  } | null>(null);
  useLayoutEffect(() => {
    const content = contentRef.current;
    const last = measuredRef.current;
    if (last && last.content === content && last.html === contentHtml) return;
    measuredRef.current = { content, html: contentHtml };
    measure();
  });

  // Then whenever its box resizes: images loading, a narrower window,
  // another text size. A message link's target opens (EXPAND_LONG_TEXT_EVENT).
  const watchedRef = useRef<{
    content: HTMLElement | null;
    stop: () => void;
  } | null>(null);
  useEffect(() => {
    const content = contentRef.current;
    if (watchedRef.current?.content === content) return;
    watchedRef.current?.stop();
    watchedRef.current = { content, stop: () => {} };
    if (!content) return;
    const observer =
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver(() => measure());
    observer?.observe(content);
    const row = content.closest<HTMLElement>("[data-message-id]");
    const expand = () => {
      // At once, so the link's scroll lands on the whole message
      if (content.dataset.longText) content.dataset.longText = "expanded";
      setExpanded(true);
    };
    row?.addEventListener(EXPAND_LONG_TEXT_EVENT, expand);
    watchedRef.current.stop = () => {
      observer?.disconnect();
      row?.removeEventListener(EXPAND_LONG_TEXT_EVENT, expand);
    };
  });
  useEffect(
    () => () => {
      watchedRef.current?.stop();
      watchedRef.current = null;
    },
    []
  );

  const toggle = (e: React.MouseEvent) => {
    // Not a click on the message (a thread opening)
    e.stopPropagation();
    if (!expanded) {
      setExpanded(true);
      return;
    }
    flushSync(() => setExpanded(false));
    // Folding a message taller than the screen would leave the button far
    // above: keep it in view
    buttonRef.current?.scrollIntoView?.({ block: "nearest" });
  };

  if (!long) return { state: undefined, toggle: null };
  return {
    state: expanded ? "expanded" : "collapsed",
    toggle: (
      <button
        ref={buttonRef}
        type="button"
        onClick={toggle}
        aria-expanded={expanded}
        data-long-text-toggle
        className="mt-1 text-sm font-medium text-parletto-plum hover:underline cursor-pointer pointer-coarse:min-h-11"
      >
        {expanded ? "Show less" : "Show more"}
      </button>
    ),
  };
}
