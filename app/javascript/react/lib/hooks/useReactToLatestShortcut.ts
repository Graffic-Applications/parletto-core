import { useEffect, useRef } from "react";
import type { RefObject } from "react";
import { shouldReactToLatestOnKey } from "../utils/reactToLatestMessage";

/**
 * Cmd/Ctrl+Shift+\ in the composer inside `containerRef` calls
 * `onReactLatest` with the editor, which opens the reaction picker on the
 * conversation's newest message and returns whether it did; focus goes back
 * to the editor when the picker closes.
 */
export function useReactToLatestShortcut(
  containerRef: RefObject<HTMLElement | null>,
  onReactLatest: ((editor: HTMLElement) => boolean) | undefined
): void {
  const onReactLatestRef = useRef(onReactLatest);
  onReactLatestRef.current = onReactLatest;

  useEffect(() => {
    const editorEl =
      containerRef.current?.querySelector<HTMLElement>("trix-editor");
    if (!editorEl) return;

    const onKeyDown = (event: KeyboardEvent) => {
      const reactLatest = onReactLatestRef.current;
      if (!reactLatest || !shouldReactToLatestOnKey(event)) return;
      // Nothing to react to still keeps the \ out of the message
      event.preventDefault();
      reactLatest(editorEl);
    };

    editorEl.addEventListener("keydown", onKeyDown);
    return () => editorEl.removeEventListener("keydown", onKeyDown);
  }, [containerRef]);
}
