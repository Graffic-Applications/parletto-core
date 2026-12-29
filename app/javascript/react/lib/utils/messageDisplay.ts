/**
 * How messages are laid out, as Slack's Messages & media → Theme offers:
 * Clean (an avatar, the name and time above the text) or Compact (no
 * avatars, the name and time inline before the text, tighter rows).
 * users.message_display holds it; the API reads "clean" when unset.
 */
export type MessageDisplay = "clean" | "compact";

export const MESSAGE_DISPLAY_OPTIONS: {
  value: MessageDisplay;
  label: string;
  description: string;
}[] = [
  {
    value: "clean",
    label: "Clean",
    description: "Avatars, with the name and time above each message.",
  },
  {
    value: "compact",
    label: "Compact",
    description:
      "No avatars, the name inline before the text, so more messages fit.",
  },
];

export function isMessageDisplay(value: unknown): value is MessageDisplay {
  return value === "clean" || value === "compact";
}
