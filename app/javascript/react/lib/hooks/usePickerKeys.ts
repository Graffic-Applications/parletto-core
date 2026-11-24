import { useEffect, useState } from "react";
import type React from "react";

interface UsePickerKeysOptions<T> {
  // The suggestions on screen, in order; empty when the list is closed
  options: T[];
  onPick: (option: T) => void;
  // Backspace in the empty field takes off the last chip
  onRemoveLast?: () => void;
  query: string;
}

/**
 * Keyboard for a "type a name" field with a suggestion list under it, as in
 * Slack: the first match is highlighted, ↑/↓ move the highlight and Enter
 * picks it, so typing a name and pressing Enter adds that person.
 */
export function usePickerKeys<T>({
  options,
  onPick,
  onRemoveLast,
  query,
}: UsePickerKeysOptions<T>) {
  const [activeIndex, setActiveIndex] = useState(0);

  // A new search starts again at its best match
  useEffect(() => {
    setActiveIndex(0);
  }, [query, options.length]);

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;

    if (event.key === "ArrowDown" && options.length > 0) {
      event.preventDefault();
      setActiveIndex((index) => (index + 1) % options.length);
    } else if (event.key === "ArrowUp" && options.length > 0) {
      event.preventDefault();
      setActiveIndex((index) => (index - 1 + options.length) % options.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      const option = options[Math.min(activeIndex, options.length - 1)];
      if (option !== undefined) onPick(option);
    } else if (event.key === "Backspace" && query === "" && onRemoveLast) {
      onRemoveLast();
    }
  };

  return { activeIndex, onKeyDown };
}
