import { useCallback, useEffect, useRef, useState } from "react";
import type { TrixEditorElement } from "../types/trix";
import {
  emojiQuery,
  loadStandardEmoji,
  standardEmojiIfLoaded,
  matchEmoji,
  type CustomEmojiLike,
  type EmojiSuggestion,
  type StandardEmoji,
} from "../utils/emojiShortcodes";
import { withSkinTone } from "../utils/skinTone";
import { useSkinTone } from "./useSkinTone";

type Position = { top: number; bottom: number; left: number; width: number };

interface UseEmojiAutocompleteOptions {
  editorRef: React.RefObject<HTMLElement | null>;
  // The organization's custom emoji, offered with the standard ones
  customEmojis?: CustomEmojiLike[];
  enabled?: boolean;
}

export interface UseEmojiAutocompleteReturn {
  isOpen: boolean;
  suggestions: EmojiSuggestion[];
  selectedIndex: number;
  position: Position | null;
  selectEmoji: (emoji: EmojiSuggestion) => void;
  close: () => void;
}

// Above the toolbar and as wide as the composer, like the mention list
const listPosition = (editor: HTMLElement): Position | null => {
  const container = editor.closest(".relative") as HTMLElement | null;
  if (!container) return null;
  const containerRect = container.getBoundingClientRect();
  const toolbar = container.querySelector("trix-toolbar");
  const top = toolbar
    ? toolbar.getBoundingClientRect().top
    : containerRect.top;
  return {
    top: 0,
    bottom: window.innerHeight - top,
    left: containerRect.left,
    width: Math.max(containerRect.width, 200),
  };
};

const NO_CUSTOM_EMOJI: CustomEmojiLike[] = [];

/**
 * Suggests emoji while ":" and two or more characters of a shortcode are
 * before the caret, the organization's custom emoji among them. Arrow keys
 * move, Enter or Tab (or a tap) replaces ":query" with the emoji and a space,
 * Escape closes. Nothing matching, no list, so Enter still sends.
 *
 * The pick goes in through Trix's document (insertString), like typed text:
 * a custom emoji as its ":name:" text, which messages show as its image.
 * A standard one that takes a skin tone is in the user's (":+1:" → 👍🏽).
 */
export const useEmojiAutocomplete = ({
  editorRef,
  customEmojis = NO_CUSTOM_EMOJI,
  enabled = true,
}: UseEmojiAutocompleteOptions): UseEmojiAutocompleteReturn => {
  const [suggestions, setSuggestions] = useState<EmojiSuggestion[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [position, setPosition] = useState<Position | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [standard, setStandard] = useState<StandardEmoji[] | null>(
    standardEmojiIfLoaded
  );
  const loading = useRef(false);
  const { skinTone } = useSkinTone();

  const close = useCallback(() => setIsOpen(false), []);

  const update = useCallback(() => {
    const editor = editorRef.current as TrixEditorElement | null;
    if (!editor?.editor) return;
    const [start, end] = editor.editor.getSelectedRange();
    const text = editor.editor.getDocument().toString();
    const query = start === end ? emojiQuery(text.slice(0, start)) : null;
    if (query === null) {
      setIsOpen(false);
      return;
    }
    // The standard emoji load on the first ":"; the effect below filters
    // again when they arrive
    if (!standard && !loading.current) {
      loading.current = true;
      loadStandardEmoji()
        .then(setStandard)
        .catch((error) => console.error("Failed to load emoji:", error))
        .finally(() => {
          loading.current = false;
        });
    }
    const matches = matchEmoji(query, standard ?? [], customEmojis).map(
      (match) =>
        match.char
          ? {
              ...match,
              char: withSkinTone(match.char, skinTone),
              insert: withSkinTone(match.insert, skinTone),
            }
          : match
    );
    if (matches.length === 0) {
      setIsOpen(false);
      return;
    }
    setSuggestions(matches);
    setSelectedIndex(0);
    setPosition(listPosition(editor));
    setIsOpen(true);
  }, [editorRef, standard, customEmojis, skinTone]);

  const selectEmoji = useCallback(
    (emoji: EmojiSuggestion) => {
      const editor = (editorRef.current as TrixEditorElement | null)?.editor;
      if (!editor) return;
      const [start] = editor.getSelectedRange();
      const text = editor.getDocument().toString();
      const query = emojiQuery(text.slice(0, start));
      if (query !== null) {
        // The colon and the query
        editor.setSelectedRange([start - query.length - 1, start]);
        editor.insertString(`${emoji.insert} `);
      }
      setIsOpen(false);
    },
    [editorRef]
  );

  // The standard emoji or custom ones arriving after the ":": filter
  // again, as a keystroke would, while the composer has focus
  useEffect(() => {
    const editor = editorRef.current;
    if (enabled && editor?.contains(document.activeElement)) update();
  }, [enabled, editorRef, update]);

  useEffect(() => {
    if (!enabled) {
      setIsOpen(false);
      return;
    }
    const editor = editorRef.current;
    if (!editor) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (!isOpen) return;
      const handled = () => {
        event.preventDefault();
        event.stopImmediatePropagation();
      };
      switch (event.key) {
        case "ArrowDown":
          handled();
          setSelectedIndex((i) => Math.min(i + 1, suggestions.length - 1));
          break;
        case "ArrowUp":
          handled();
          setSelectedIndex((i) => Math.max(i - 1, 0));
          break;
        case "Enter":
        case "Tab":
          if (event.shiftKey) return;
          handled();
          if (suggestions[selectedIndex]) {
            selectEmoji(suggestions[selectedIndex]);
          }
          break;
        case "Escape":
          handled();
          close();
          break;
      }
    };
    const onBlur = () => setTimeout(close, 150);

    editor.addEventListener("trix-change", update);
    editor.addEventListener("trix-selection-change", update);
    editor.addEventListener("keydown", onKeyDown, { capture: true });
    editor.addEventListener("blur", onBlur);
    return () => {
      editor.removeEventListener("trix-change", update);
      editor.removeEventListener("trix-selection-change", update);
      editor.removeEventListener("keydown", onKeyDown, { capture: true });
      editor.removeEventListener("blur", onBlur);
    };
  }, [
    enabled,
    editorRef,
    update,
    isOpen,
    suggestions,
    selectedIndex,
    selectEmoji,
    close,
  ]);

  return {
    isOpen: enabled && isOpen,
    suggestions,
    selectedIndex,
    position,
    selectEmoji,
    close,
  };
};
