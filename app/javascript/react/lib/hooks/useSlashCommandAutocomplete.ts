import { useCallback, useEffect, useState } from "react";
import type { TrixEditorElement } from "../types/trix";
import {
  matchingSlashCommands,
  type SlashCommand,
} from "../utils/slashCommands";

type Position = { top: number; bottom: number; left: number; width: number };

interface UseSlashCommandAutocompleteOptions {
  editorRef: React.RefObject<HTMLElement | null>;
  /** The commands offered; none turns the list off */
  commands?: SlashCommand[];
  enabled?: boolean;
}

export interface UseSlashCommandAutocompleteReturn {
  isOpen: boolean;
  filteredCommands: SlashCommand[];
  selectedIndex: number;
  position: Position | null;
  selectCommand: (command: SlashCommand) => void;
  close: () => void;
}

/** The text before the caret while it is still a command name: "/sh" */
export const slashQuery = (beforeCursor: string): string | null => {
  const match = beforeCursor.match(/^\/([a-zA-Z0-9_-]*)$/);
  return match ? match[1] : null;
};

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

/**
 * Suggests slash commands while "/" and a partial name are all
 * the composer holds before the caret. Arrow keys move, Enter or Tab puts
 * "/name " in the composer (it doesn't send) and Escape closes.
 */
export const useSlashCommandAutocomplete = ({
  editorRef,
  commands,
  enabled = true,
}: UseSlashCommandAutocompleteOptions): UseSlashCommandAutocompleteReturn => {
  const [filteredCommands, setFilteredCommands] = useState<SlashCommand[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [position, setPosition] = useState<Position | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const active = enabled && !!commands?.length;

  const close = useCallback(() => setIsOpen(false), []);

  const update = useCallback(() => {
    const editor = editorRef.current as TrixEditorElement | null;
    if (!editor?.editor || !commands) return;
    const [start, end] = editor.editor.getSelectedRange();
    const text = editor.editor.getDocument().toString();
    const query = start === end ? slashQuery(text.slice(0, start)) : null;
    const matches = query === null ? [] : matchingSlashCommands(query, commands);
    if (matches.length === 0) {
      setIsOpen(false);
      return;
    }
    setFilteredCommands(matches);
    setSelectedIndex(0);
    setPosition(listPosition(editor));
    setIsOpen(true);
  }, [editorRef, commands]);

  const selectCommand = useCallback(
    (command: SlashCommand) => {
      const editor = (editorRef.current as TrixEditorElement | null)?.editor;
      if (!editor) return;
      const [start] = editor.getSelectedRange();
      editor.setSelectedRange([0, start]);
      editor.insertString(`/${command.name} `);
      setIsOpen(false);
    },
    [editorRef]
  );

  // The commands can arrive after the "/" (a bot's load with the channel):
  // filter again then, as a keystroke would, while the composer has focus
  useEffect(() => {
    const editor = editorRef.current;
    if (active && editor?.contains(document.activeElement)) update();
  }, [active, editorRef, update]);

  useEffect(() => {
    if (!active) {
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
          setSelectedIndex((i) => Math.min(i + 1, filteredCommands.length - 1));
          break;
        case "ArrowUp":
          handled();
          setSelectedIndex((i) => Math.max(i - 1, 0));
          break;
        case "Enter":
        case "Tab":
          if (event.shiftKey) return;
          handled();
          if (filteredCommands[selectedIndex]) {
            selectCommand(filteredCommands[selectedIndex]);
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
    active,
    editorRef,
    update,
    isOpen,
    filteredCommands,
    selectedIndex,
    selectCommand,
    close,
  ]);

  return {
    isOpen: active && isOpen,
    filteredCommands,
    selectedIndex,
    position,
    selectCommand,
    close,
  };
};
