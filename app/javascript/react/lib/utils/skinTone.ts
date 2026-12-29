// The skin tone someone picked once (users.skin_tone), used by every emoji
// picker, the quick reactions and ":shortcode:" in the composer, as in Slack.
// Which emoji take a tone, and how, comes from emoji-picker-react's own data
// (the variations the picker shows), so the two always agree.
import { emojiByUnified, SkinTones } from "emoji-picker-react";

export type SkinTone = `${SkinTones}`;

export const SKIN_TONE_NEUTRAL: SkinTone = "neutral";

// Light to dark, as the picker's tone selector and Settings show them
export const SKIN_TONE_OPTIONS: { value: SkinTone; label: string }[] = [
  { value: "neutral", label: "Default" },
  { value: "1f3fb", label: "Light" },
  { value: "1f3fc", label: "Medium-light" },
  { value: "1f3fd", label: "Medium" },
  { value: "1f3fe", label: "Medium-dark" },
  { value: "1f3ff", label: "Dark" },
];

const SKIN_TONES = new Set<string>(SKIN_TONE_OPTIONS.map((o) => o.value));

export const isSkinTone = (value: unknown): value is SkinTone =>
  typeof value === "string" && SKIN_TONES.has(value);

// What the server sent, or neutral
export const skinToneOf = (value: unknown): SkinTone =>
  isSkinTone(value) ? value : SKIN_TONE_NEUTRAL;

const unifiedOf = (emoji: string) =>
  Array.from(emoji)
    .map((char) => char.codePointAt(0)!.toString(16))
    .join("-");

const charOf = (unified: string) =>
  String.fromCodePoint(...unified.split("-").map((hex) => parseInt(hex, 16)));

/**
 * The emoji in the tone: 👍 → 👍🏽. One already toned takes the new tone
 * (neutral takes it off). An emoji with no tones, a custom ":name:" or
 * anything the picker doesn't know comes back as it was.
 */
export const withSkinTone = (emoji: string, tone: SkinTone): string => {
  if (!emoji || emoji.startsWith(":")) return emoji;
  const unified = unifiedOf(emoji);
  // The picker's data keeps U+FE0F on some ("270c-fe0f") and not on
  // others, and typed text may have it or not
  const data =
    emojiByUnified(unified) ??
    emojiByUnified(unified.replace(/-fe0f/g, "")) ??
    emojiByUnified(`${unified}-fe0f`);
  const variations = data?.v;
  if (!data || !variations?.length) return emoji;
  if (tone === SKIN_TONE_NEUTRAL) return charOf(data.u);
  // Two people (🧑‍🤝‍🧑) have a variation per pair of tones: both in this one
  const toned = variations.find((variation) =>
    variation
      .split("-")
      .filter((code) => SKIN_TONES.has(code))
      .every((code) => code === tone)
  );
  return toned ? charOf(toned) : emoji;
};

