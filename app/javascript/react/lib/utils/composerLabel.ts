import type { Channel } from "../../types";

/**
 * "Alice", "Alice and Bob", "Alice, Bob, and Carol".
 */
const listNames = (names: string[]): string => {
  if (names.length <= 2) return names.join(" and ");
  return `${names.slice(0, -1).join(", ")}, and ${names[names.length - 1]}`;
};

/**
 * Accessible name for a DM composer: "Message Alice and Bob", or "Message"
 * while no one is picked yet.
 */
export const dmComposerLabel = (members: Array<{ name: string }>): string =>
  members.length > 0
    ? `Message ${listNames(members.map((m) => m.name))}`
    : "Message";

/**
 * Accessible name for a conversation's composer: "Message #General" for a
 * channel, "Message Alice" for a DM. The placeholder disappears once text is
 * typed, so it can't be the editor's name.
 */
export const composerLabel = (
  channel: Pick<Channel, "kind" | "name" | "members">
): string =>
  channel.kind === "direct_message"
    ? dmComposerLabel(channel.members ?? [])
    : `Message #${channel.name}`;
