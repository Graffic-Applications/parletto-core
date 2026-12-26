import type { Channel } from "../../types";

/**
 * "Alice", "Alice and Bob", "Alice, Bob, and Carol".
 */
const listNames = (names: string[]): string => {
  if (names.length <= 2) return names.join(" and ");
  return `${names.slice(0, -1).join(", ")}, and ${names[names.length - 1]}`;
};

type Conversation = Pick<Channel, "kind" | "name" | "members">;

// The composer and the message list it posts to are named after the same
// conversation ("Message #General" / "Messages in #General"), so both labels
// are built here from one list of names.
const dmNames = (members: Array<{ name: string }>): string =>
  listNames(members.map((m) => m.name));

/**
 * Accessible name for a DM composer: "Message Alice and Bob", or "Message"
 * while no one is picked yet.
 */
export const dmComposerLabel = (members: Array<{ name: string }>): string =>
  members.length > 0 ? `Message ${dmNames(members)}` : "Message";

/**
 * Accessible name for a conversation's composer: "Message #General" for a
 * channel, "Message Alice" for a DM. The placeholder disappears once text is
 * typed, so it can't be the editor's name.
 */
export const composerLabel = (channel: Conversation): string =>
  channel.kind === "direct_message"
    ? dmComposerLabel(channel.members ?? [])
    : `Message #${channel.name}`;

/**
 * Accessible name for a DM's message log: "Messages with Alice and Bob", or
 * "Messages" while no one is picked yet.
 */
export const dmMessageListLabel = (members: Array<{ name: string }>): string =>
  members.length > 0 ? `Messages with ${dmNames(members)}` : "Messages";

/**
 * Accessible name for a conversation's message log: "Messages in #General"
 * for a channel, "Messages with Alice" for a DM.
 */
export const messageListLabel = (channel: Conversation): string =>
  channel.kind === "direct_message"
    ? dmMessageListLabel(channel.members ?? [])
    : `Messages in #${channel.name}`;

// The thread panel's reply log; its composer is "Reply in thread"
export const THREAD_LIST_LABEL = "Thread";

/**
 * The conversation under "Thread" in the phone thread header: "#general" for
 * a channel, the people's names for a DM ("Alice", "Alice and Bob"). The
 * channel page's DM has its members, not the sidebar's display name.
 */
export const threadChannelLabel = (channel: Conversation): string =>
  channel.kind !== "direct_message"
    ? `#${channel.name}`
    : channel.members?.length
      ? dmNames(channel.members)
      : channel.name;

/**
 * The thread composer's checkbox that also posts the reply in the
 * conversation's timeline: "Also send to #General" for a
 * channel, "Also send as direct message" for a DM.
 */
export const alsoSendLabel = (channel: Pick<Channel, "kind" | "name">): string =>
  channel.kind === "direct_message"
    ? "Also send as direct message"
    : `Also send to #${channel.name}`;
