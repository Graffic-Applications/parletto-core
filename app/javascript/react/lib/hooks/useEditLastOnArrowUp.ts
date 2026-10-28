import { useEffect, useRef } from "react";
import type { RefObject } from "react";
import type { TrixEditorElement } from "../types/trix";
import { shouldEditLastOnKey } from "../utils/editLastMessage";

/**
 * ArrowUp in the empty composer inside `containerRef` calls `onEditLast`,
 * which opens the edit dialog for the user's last message and returns
 * whether it did. Only then is Trix's caret movement suppressed.
 */
export function useEditLastOnArrowUp(
  containerRef: RefObject<HTMLElement | null>,
  onEditLast: (() => boolean) | undefined
): void {
  const onEditLastRef = useRef(onEditLast);
  onEditLastRef.current = onEditLast;

  useEffect(() => {
    const editorEl = containerRef.current?.querySelector(
      "trix-editor"
    ) as TrixEditorElement | null;
    if (!editorEl) return;

    const onKeyDown = (event: KeyboardEvent) => {
      const editLast = onEditLastRef.current;
      if (!editLast || !shouldEditLastOnKey(event, editorEl)) return;
      if (editLast()) event.preventDefault();
    };

    editorEl.addEventListener("keydown", onKeyDown);
    return () => editorEl.removeEventListener("keydown", onKeyDown);
  }, [containerRef]);
}
