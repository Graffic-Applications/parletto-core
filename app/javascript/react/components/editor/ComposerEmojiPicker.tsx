import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import EmojiPicker, { EmojiClickData, Theme } from "emoji-picker-react";
import {
  pickedEmoji,
  useCustomEmojiPicker,
} from "../../lib/hooks/useCustomEmojiPicker";
import { useResolvedTheme } from "../../lib/hooks/useResolvedTheme";

interface ComposerEmojiPickerProps {
  open: boolean;
  // The emoji button; on a phone it is in the closed "Aa" menu, so the
  // picker goes by the toolbar
  anchor: HTMLElement | null;
  onOpenChange: (open: boolean) => void;
  // The emoji to insert: the character, or ":name:" for a custom emoji
  onPick: (emoji: string) => void;
  // Focus the search box (not on a phone, where it would bring up the keyboard)
  autoFocusSearch?: boolean;
}

const WIDTH = 350;
const HEIGHT = 400;
const MARGIN = 8;

type Placement = { left: number; bottom: number; width: number; height: number };

// Above the composer's toolbar, from the button's left edge, inside the
// viewport. Fixed and portalled to the body: the editor container clips and
// the channel column's transform would offset a fixed element inside it.
const placementFor = (anchor: HTMLElement): Placement | null => {
  const toolbar = anchor.closest("trix-toolbar") ?? anchor;
  const toolbarRect = toolbar.getBoundingClientRect();
  const buttonRect = anchor.getBoundingClientRect();
  const { clientWidth, clientHeight } = document.documentElement;
  const width = Math.min(WIDTH, clientWidth - 2 * MARGIN);
  // The button in the closed Aa menu has no box
  const from = buttonRect.width > 0 ? buttonRect.left : toolbarRect.left;
  const left = Math.max(MARGIN, Math.min(from, clientWidth - width - MARGIN));
  return {
    left,
    bottom: clientHeight - toolbarRect.top + 4,
    width,
    height: Math.max(250, Math.min(HEIGHT, toolbarRect.top - 4 - MARGIN)),
  };
};

/**
 * The composer's emoji picker: the same picker as reactions,
 * the organization's custom emoji in its "Custom" group. Closes on a pick,
 * Escape or a tap outside it.
 */
export const ComposerEmojiPicker: React.FC<ComposerEmojiPickerProps> = ({
  open,
  anchor,
  onOpenChange,
  onPick,
  autoFocusSearch = true,
}) => {
  const pickerRef = useRef<HTMLDivElement>(null);
  const [placement, setPlacement] = useState<Placement | null>(null);
  const theme = useResolvedTheme() === "dark" ? Theme.DARK : Theme.LIGHT;
  const customEmojiPicker = useCustomEmojiPicker();

  useLayoutEffect(() => {
    if (!open || !anchor) {
      setPlacement(null);
      return;
    }
    const place = () => setPlacement(placementFor(anchor));
    place();
    window.addEventListener("resize", place);
    window.visualViewport?.addEventListener("resize", place);
    return () => {
      window.removeEventListener("resize", place);
      window.visualViewport?.removeEventListener("resize", place);
    };
  }, [open, anchor]);

  useEffect(() => {
    if (!anchor) return;
    anchor.setAttribute("aria-expanded", String(open));
  }, [anchor, open]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: Event) => {
      const target = event.target as Node;
      if (!pickerRef.current?.contains(target) && !anchor?.contains(target)) {
        onOpenChange(false);
      }
    };
    // Escape closes the picker only, not a thread or dialog around it
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      onOpenChange(false);
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("touchstart", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown, true);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("touchstart", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [open, anchor, onOpenChange]);

  if (!open || !placement) return null;

  return createPortal(
    <div
      ref={pickerRef}
      role="dialog"
      aria-label="Emoji"
      data-composer-emoji-picker
      className="fixed z-[9999]"
      style={{ left: placement.left, bottom: placement.bottom }}
    >
      <EmojiPicker
        theme={theme}
        onEmojiClick={(emojiData: EmojiClickData) => onPick(pickedEmoji(emojiData))}
        {...customEmojiPicker}
        autoFocusSearch={autoFocusSearch}
        skinTonesDisabled
        previewConfig={{ showPreview: false }}
        width={placement.width}
        height={placement.height}
      />
    </div>,
    document.body
  );
};
