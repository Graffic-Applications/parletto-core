import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import EmojiPicker, { EmojiClickData, Theme } from "emoji-picker-react";
import {
  pickedEmoji,
  useCustomEmojiPicker,
} from "../../lib/hooks/useCustomEmojiPicker";
import { useResolvedTheme } from "../../lib/hooks/useResolvedTheme";
import { usersService } from "../../lib/services/users";

// A pick goes first in the quick reactions too, as in Slack; failing to
// save it changes nothing in the message
const recordPick = (emoji: string) => {
  usersService.recordRecentEmoji(emoji).catch(() => {});
};

interface ComposerEmojiPickerProps {
  open: boolean;
  // The emoji button; on a phone it is in the closed "Aa" menu, so the
  // picker goes by the toolbar
  anchor: HTMLElement | null;
  onOpenChange: (open: boolean) => void;
  // Closed with Escape: the editor takes the focus back
  onEscape?: () => void;
  // The emoji to insert: the character, or ":name:" for a custom emoji
  onPick: (emoji: string) => void;
  // Focus the search box (not on a phone, where it would bring up the keyboard)
  autoFocusSearch?: boolean;
}

const WIDTH = 350;
const HEIGHT = 400;
const MARGIN = 8;

type Placement = { left: number; top: number; width: number; height: number };

// Where the picker is portalled: the body, or the dialog the composer is in
// (the edit dialog), whose focus trap and outside-click close would
// otherwise take the picker for the page behind it. The editor container
// clips, and the channel column's transform would offset a fixed element
// inside it.
const portalTargetFor = (anchor: HTMLElement | null): HTMLElement =>
  anchor?.closest<HTMLElement>("[role='dialog']") ?? document.body;

// Where 0,0 of a fixed element in the target lands: a transformed dialog is
// the containing block of its fixed children
const fixedOrigin = (target: HTMLElement) => {
  if (target === document.body) return { left: 0, top: 0 };
  const probe = document.createElement("div");
  probe.style.cssText = "position:fixed;left:0;top:0;width:0;height:0";
  target.appendChild(probe);
  const { left, top } = probe.getBoundingClientRect();
  probe.remove();
  return { left, top };
};

// Above the composer's toolbar, from the button's left edge, inside the
// viewport
const placementFor = (anchor: HTMLElement, target: HTMLElement): Placement | null => {
  const toolbar = anchor.closest("trix-toolbar") ?? anchor;
  const toolbarRect = toolbar.getBoundingClientRect();
  const buttonRect = anchor.getBoundingClientRect();
  const { clientWidth, clientHeight } = document.documentElement;
  const width = Math.min(WIDTH, clientWidth - 2 * MARGIN);
  // The button in the closed Aa menu has no box
  const from = buttonRect.width > 0 ? buttonRect.left : toolbarRect.left;
  const left = Math.max(MARGIN, Math.min(from, clientWidth - width - MARGIN));
  const height = Math.max(
    250,
    Math.min(HEIGHT, toolbarRect.top - 4 - MARGIN, clientHeight - 2 * MARGIN)
  );
  const top = Math.max(MARGIN, toolbarRect.top - 4 - height);
  const origin = fixedOrigin(target);
  return { left: left - origin.left, top: top - origin.top, width, height };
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
  onEscape,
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
    const place = () => setPlacement(placementFor(anchor, portalTargetFor(anchor)));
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
    // Escape closes the picker only, not a thread or dialog around it: on
    // the window, before the document's listeners
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      onOpenChange(false);
      onEscape?.();
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("touchstart", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("touchstart", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [open, anchor, onOpenChange, onEscape]);

  if (!open || !placement) return null;

  return createPortal(
    <div
      ref={pickerRef}
      role="dialog"
      aria-label="Emoji"
      data-composer-emoji-picker
      className="fixed z-[9999]"
      style={{ left: placement.left, top: placement.top }}
    >
      <EmojiPicker
        theme={theme}
        onEmojiClick={(emojiData: EmojiClickData) => {
          const emoji = pickedEmoji(emojiData);
          onPick(emoji);
          recordPick(emoji);
        }}
        {...customEmojiPicker}
        autoFocusSearch={autoFocusSearch}
        skinTonesDisabled
        previewConfig={{ showPreview: false }}
        width={placement.width}
        height={placement.height}
      />
    </div>,
    portalTargetFor(anchor)
  );
};
