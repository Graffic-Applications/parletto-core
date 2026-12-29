import React, { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import EmojiPicker, { EmojiClickData, Theme } from "emoji-picker-react";
import { useAuth } from "../../contexts/AuthContext";
import { usersService } from "../../lib/services/users";
import { useQuickReactions } from "../../lib/hooks/useQuickReactions";
import { useSkinTone, useSkinTonePicker } from "../../lib/hooks/useSkinTone";
import {
  pickedEmoji,
  useCustomEmojiPicker,
} from "../../lib/hooks/useCustomEmojiPicker";
import { useResolvedTheme } from "../../lib/hooks/useResolvedTheme";
import {
  QUICK_REACTION_SLOTS,
  TOOLBAR_QUICK_REACTIONS,
} from "../../lib/utils/recentEmoji";
import { SKIN_TONE_NEUTRAL, withSkinTone } from "../../lib/utils/skinTone";
import { ReactionEmoji } from "../ui/ReactionEmoji";

type Mode = "recent" | "own";

const OPTIONS: { value: Mode; label: string; description: string }[] = [
  {
    value: "recent",
    label: "Most recent",
    description: "The emoji you reacted with or picked last, newest first.",
  },
  {
    value: "own",
    label: "My own",
    description:
      "The emoji you choose below, always in the same places. Your recent ones fill any empty slot.",
  },
];

// Settings → Appearance → Quick reactions (PCORE-866), as Slack's "One-click
// reactions": the most recent emoji (users.quick_reactions null) or the
// user's own set, a slot each, which the hover bar (the first ones) and the
// phone's long-press sheet (all of them) show first. Saved at once, put back
// if the save fails. Kept without a tone, and shown in the user's.
export const QuickReactionsSection: React.FC = () => {
  const { user, setUser } = useAuth();
  const { skinTone } = useSkinTone();
  const skinTonePicker = useSkinTonePicker();
  const customEmojiPicker = useCustomEmojiPicker();
  const emojiTheme = useResolvedTheme() === "dark" ? Theme.DARK : Theme.LIGHT;
  // What "My own" starts from: the row shown now, so nothing moves
  const shown = useQuickReactions(QUICK_REACTION_SLOTS);
  const [saving, setSaving] = useState(false);
  // The slot whose picker is open
  const [pickingSlot, setPickingSlot] = useState<number | null>(null);
  const pickerRef = useRef<HTMLDivElement>(null);

  const chosen = user?.quick_reactions ?? null;
  const mode: Mode = chosen ? "own" : "recent";

  useEffect(() => {
    if (pickingSlot === null) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(event.target as Node)) {
        setPickingSlot(null);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPickingSlot(null);
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [pickingSlot]);

  const save = async (next: string[] | null) => {
    if (!user) return;
    const previous = user.quick_reactions ?? null;
    // As with the theme: apply at once; the response is not applied, so a
    // slow one can't undo a quicker second pick
    setUser({ ...user, quick_reactions: next });
    setSaving(true);
    try {
      await usersService.update({ quick_reactions: next });
    } catch (error) {
      console.error("Error updating quick reactions:", error);
      setUser((current) =>
        current && (current.quick_reactions ?? null) === next
          ? { ...current, quick_reactions: previous }
          : current
      );
      toast.error("Failed to save the quick reactions. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const updateMode = (next: Mode) => {
    if (next === mode) return;
    setPickingSlot(null);
    void save(
      next === "own"
        ? shown.map((emoji) => withSkinTone(emoji, SKIN_TONE_NEUTRAL))
        : null
    );
  };

  // The emoji goes in the slot (the next free one for an empty slot), and
  // leaves any other slot it was in
  const choose = (slot: number, emojiData: EmojiClickData) => {
    const emoji = withSkinTone(pickedEmoji(emojiData), SKIN_TONE_NEUTRAL);
    const list = [...(chosen ?? [])];
    const target = Math.min(slot, list.length);
    list[target] = emoji;
    const next = list.filter((e, i) => e !== emoji || i === target);
    setPickingSlot(null);
    void save(next.slice(0, QUICK_REACTION_SLOTS));
  };

  const remove = (slot: number) => {
    setPickingSlot(null);
    void save((chosen ?? []).filter((_, i) => i !== slot));
  };

  return (
    <fieldset
      className="mt-6 bg-white border border-gray-200 rounded-lg p-6"
      aria-busy={saving}
    >
      <legend className="sr-only">Quick reactions</legend>
      <h3 className="text-lg font-semibold text-gray-900 mb-1">
        Quick reactions
      </h3>
      <p className="text-sm text-gray-600 mb-4">
        The emoji one click or tap away: the first {TOOLBAR_QUICK_REACTIONS}{" "}
        on a message's hover bar, all {QUICK_REACTION_SLOTS} when you press
        and hold a message on a phone.
      </p>
      <div className="space-y-3">
        {OPTIONS.map((option) => {
          const id = `quick_reactions_${option.value}`;
          return (
            <div
              key={id}
              className="relative flex items-start gap-3 p-3 border border-gray-200 rounded-md hover:bg-gray-50 has-[:checked]:border-parletto-plum"
            >
              <input
                type="radio"
                id={id}
                name="quick_reactions"
                value={option.value}
                checked={mode === option.value}
                onChange={() => updateMode(option.value)}
                aria-describedby={`${id}_description`}
                className="relative z-10 mt-1 h-4 w-4 accent-parletto-plum"
              />
              <div className="text-sm">
                <label
                  htmlFor={id}
                  className="block font-medium text-gray-900 cursor-pointer after:absolute after:inset-0"
                >
                  {option.label}
                </label>
                <p id={`${id}_description`} className="text-gray-600">
                  {option.description}
                </p>
              </div>
            </div>
          );
        })}
      </div>

      {chosen && (
        <div ref={pickerRef} className="relative mt-4">
          <ol
            aria-label="My quick reactions"
            className="flex flex-wrap gap-3"
          >
            {Array.from({ length: QUICK_REACTION_SLOTS }, (_, slot) => {
              const emoji = chosen[slot];
              const position = slot + 1;
              return (
                <li key={slot} className="relative">
                  <button
                    type="button"
                    onClick={() =>
                      setPickingSlot((open) => (open === slot ? null : slot))
                    }
                    aria-label={
                      emoji
                        ? `Quick reaction ${position}: ${emoji}. Choose another`
                        : `Quick reaction ${position}: empty. Choose one`
                    }
                    aria-expanded={pickingSlot === slot}
                    data-quick-reaction-slot={position}
                    className={`h-11 w-11 flex items-center justify-center text-2xl rounded-md border hover:bg-gray-50 ${
                      emoji
                        ? "border-gray-300"
                        : "border-dashed border-gray-300 text-gray-400 text-xl"
                    } ${pickingSlot === slot ? "border-parletto-plum" : ""}`}
                  >
                    {emoji ? (
                      <ReactionEmoji emoji={withSkinTone(emoji, skinTone)} />
                    ) : (
                      <span aria-hidden="true">+</span>
                    )}
                  </button>
                  {emoji && (
                    <button
                      type="button"
                      onClick={() => remove(slot)}
                      aria-label={`Remove quick reaction ${position}`}
                      title="Remove"
                      className="absolute -top-1.5 -right-1.5 h-5 w-5 flex items-center justify-center rounded-full bg-gray-600 text-white text-xs leading-none hover:bg-gray-800 after:absolute after:-inset-2"
                    >
                      <span aria-hidden="true">×</span>
                    </button>
                  )}
                </li>
              );
            })}
          </ol>
          {pickingSlot !== null && (
            <div className="absolute top-full left-0 mt-2 z-50">
              <EmojiPicker
                theme={emojiTheme}
                onEmojiClick={(data: EmojiClickData) =>
                  choose(pickingSlot, data)
                }
                autoFocusSearch={false}
                {...customEmojiPicker}
                {...skinTonePicker}
                previewConfig={{ showPreview: false }}
                width={350}
                height={400}
              />
            </div>
          )}
        </div>
      )}
    </fieldset>
  );
};
