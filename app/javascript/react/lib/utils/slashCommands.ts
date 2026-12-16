// Slash commands typed at the start of the composer

import { parseHtmlInert } from "./inertHtml";

export type SlashCommandName =
  | "shrug"
  | "me"
  | "topic"
  | "status"
  | "away"
  | "active";

export interface SlashCommand {
  /** A built-in's SlashCommandName, or a bot's command */
  name: string;
  /** What follows the command, e.g. "[text]" */
  args?: string;
  hint: string;
  /** A bot's command: the bot's name, shown on the right of the list */
  botName?: string;
}

export const SHRUG = "¯\\_(ツ)_/¯";

/** The status emoji when none is given, as in Settings → About Me */
export const DEFAULT_STATUS_EMOJI = "💬";

export const SLASH_COMMANDS: (SlashCommand & { name: SlashCommandName })[] = [
  { name: "shrug", args: "[text]", hint: `Send your text followed by ${SHRUG}` },
  { name: "me", args: "[action]", hint: "Send an action, e.g. /me is stepping out" },
  { name: "topic", args: "[text]", hint: "Set the channel topic" },
  {
    name: "status",
    args: "[emoji] [text]",
    hint: "Set your status; /status clear removes it",
  },
  { name: "away", hint: "Appear away: others don't see you online" },
  { name: "active", hint: "Show others when you're online" },
];

const COMMAND_NAMES = new Set<string>(SLASH_COMMANDS.map((c) => c.name));

export type ParsedComposerText =
  /** Sent as typed: no slash, or an unknown command */
  | { type: "message" }
  /** Starts with "//": sent with the first slash dropped */
  | { type: "escaped" }
  | {
      type: "command";
      name: SlashCommandName;
      args: string;
      /** Characters of "/name " to strip from the message */
      prefixLength: number;
    }
  /** A command of a bot in the channel: it goes to the bot, nothing is sent */
  | { type: "bot"; name: string; args: string };

/**
 * Reads the composer's plain text (Trix's document string). The command must
 * be the very first thing, followed by spaces, a line break or the end. Only
 * spaces count as part of the prefix, as a line break is markup in the HTML.
 * `botCommandNames` are the commands of the bots in the channel.
 */
export function parseSlashCommand(
  text: string,
  botCommandNames: string[] = []
): ParsedComposerText {
  if (text.startsWith("//")) return { type: "escaped" };

  const match = text.match(/^\/([a-zA-Z0-9-]+)(?:[ \u00a0]+|(?=\s)|$)/);
  if (!match) return { type: "message" };

  const name = match[1].toLowerCase();
  if (!COMMAND_NAMES.has(name)) {
    if (!botCommandNames.includes(name)) return { type: "message" };
    return { type: "bot", name, args: text.slice(match[0].length).trim() };
  }

  return {
    type: "command",
    name: name as SlashCommandName,
    args: text.slice(match[0].length).trim(),
    prefixLength: match[0].length,
  };
}

/** Commands whose name starts with what was typed after "/" */
export function matchingSlashCommands(
  query: string,
  commands: SlashCommand[] = SLASH_COMMANDS
): SlashCommand[] {
  const lower = query.toLowerCase();
  return commands.filter((command) => command.name.startsWith(lower));
}

export type StatusArgs =
  | { clear: true }
  | { clear: false; emoji: string | null; text: string };

// A run of emoji characters with at least one pictograph or flag letter, so
// digits or "#" alone don't count
const EMOJI_TOKEN =
  /^(?=.*[\p{Extended_Pictographic}\p{Regional_Indicator}])[\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}\p{Emoji_Component}]+$/u;

/** "/status 🌴 On holiday", "/status On holiday" or "/status clear" */
export function parseStatusArgs(args: string): StatusArgs {
  const trimmed = args.trim();
  if (trimmed.toLowerCase() === "clear") return { clear: true };

  const [first = "", ...rest] = trimmed.split(/\s+/);
  if (EMOJI_TOKEN.test(first)) {
    return { clear: false, emoji: first, text: rest.join(" ") };
  }
  return { clear: false, emoji: null, text: trimmed };
}

/** Drops the first `count` characters of text, keeping the markup around it */
export function stripLeadingText(html: string, count: number): string {
  const wrapper = parseHtmlInert(html);
  const walker = wrapper.ownerDocument.createTreeWalker(
    wrapper,
    NodeFilter.SHOW_TEXT
  );
  let remaining = count;
  let node: Text | null;
  while (remaining > 0 && (node = walker.nextNode() as Text | null)) {
    const take = Math.min(remaining, node.data.length);
    node.data = node.data.slice(take);
    remaining -= take;
  }
  return wrapper.innerHTML;
}

const lastBlock = (wrapper: HTMLElement) => {
  const last = wrapper.lastElementChild;
  if (last?.tagName === "DIV" && wrapper.lastChild === last) return last;
  const block = wrapper.ownerDocument.createElement("div");
  wrapper.appendChild(block);
  return block;
};

/** "/shrug fine" → "fine ¯\_(ツ)_/¯" */
export function shrugHtml(html: string, prefixLength: number): string {
  const wrapper = parseHtmlInert(stripLeadingText(html, prefixLength));
  const block = lastBlock(wrapper);
  const hasText =
    (wrapper.textContent ?? "").replace(/\u00a0/g, " ").trim() !== "" ||
    !!wrapper.querySelector("figure, img");
  block.appendChild(
    wrapper.ownerDocument.createTextNode(hasText ? ` ${SHRUG}` : SHRUG)
  );
  return wrapper.innerHTML;
}

/** "/me is stepping out" from Ana → "<em>Ana is stepping out</em>" */
export function meHtml(
  html: string,
  prefixLength: number,
  name: string
): string {
  const wrapper = parseHtmlInert(stripLeadingText(html, prefixLength));
  const doc = wrapper.ownerDocument;
  const first = wrapper.firstElementChild;
  if (first?.tagName === "DIV" && wrapper.firstChild === first) {
    first.prepend(doc.createTextNode(`${name} `));
  } else {
    const block = doc.createElement("div");
    block.textContent = name;
    wrapper.prepend(block);
  }

  Array.from(wrapper.children).forEach((child) => {
    if (child.tagName !== "DIV") return;
    const em = doc.createElement("em");
    em.append(...Array.from(child.childNodes));
    child.appendChild(em);
  });
  return wrapper.innerHTML;
}
