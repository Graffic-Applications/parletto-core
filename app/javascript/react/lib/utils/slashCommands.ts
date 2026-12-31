// Slash commands typed at the start of the composer

import {
  addDays,
  addMinutes,
  setHours,
  setMinutes,
  startOfDay,
} from "date-fns";
import { parseHtmlInert } from "./inertHtml";

export type SlashCommandName =
  | "shrug"
  | "me"
  | "topic"
  | "status"
  | "away"
  | "active"
  | "remind"
  | "dnd"
  | "mute"
  | "unmute"
  | "leave"
  | "join"
  | "open"
  | "invite"
  | "msg"
  | "dm"
  | "search"
  | "archive"
  | "collapse"
  | "expand"
  | "who"
  | "remove"
  | "kick"
  | "rename"
  | "shortcuts"
  | "prefs"
  | "invite_people"
  | "darkmode"
  | "saved";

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
  {
    name: "remind",
    args: "me [when] to [text]",
    hint: "Set a reminder, e.g. /remind me in 20 minutes to call Bo; /remind list shows yours",
  },
  {
    name: "dnd",
    args: "[duration]",
    hint: "Pause notifications, e.g. /dnd 1 hour; /dnd off resumes",
  },
  { name: "mute", hint: "Mute this conversation" },
  { name: "unmute", hint: "Unmute this conversation" },
  { name: "leave", hint: "Leave this channel" },
  { name: "join", args: "#channel", hint: "Join a channel and open it" },
  {
    name: "open",
    args: "#channel or @person",
    hint: "Open a channel or a direct message",
  },
  {
    name: "invite",
    args: "@person [@person…]",
    hint: "Add people to this channel",
  },
  {
    name: "msg",
    args: "@person [text]",
    hint: "Open a direct message, with your text in its composer",
  },
  { name: "dm", args: "@person [text]", hint: "The same as /msg" },
  { name: "search", args: "[text]", hint: "Search messages" },
  { name: "archive", hint: "Archive this channel" },
  {
    name: "collapse",
    hint: "Hide every image, video and link preview in this conversation",
  },
  {
    name: "expand",
    hint: "Show every image, video and link preview in this conversation",
  },
  { name: "who", hint: "List the members of this conversation" },
  { name: "remove", args: "@person", hint: "Remove someone from this channel" },
  { name: "kick", args: "@person", hint: "The same as /remove" },
  { name: "rename", args: "[new name]", hint: "Rename this channel" },
  { name: "shortcuts", hint: "Show the keyboard shortcuts" },
  { name: "prefs", hint: "Open Preferences, your settings" },
  {
    name: "invite_people",
    hint: "Invite people to the organization by email",
  },
  { name: "darkmode", hint: "Turn dark mode on or off" },
  { name: "saved", hint: "Open your saved items" },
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

  const match = text.match(/^\/([a-zA-Z0-9_-]+)(?:[ \u00a0]+|(?=\s)|$)/);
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

const HOUR = 60;
const DAY = 24 * HOUR;
const UNIT_MINUTES = new Map<string, number>([
  ...["m", "min", "mins", "minute", "minutes"].map((u) => [u, 1] as const),
  ...["h", "hr", "hrs", "hour", "hours"].map((u) => [u, HOUR] as const),
  ...["d", "day", "days"].map((u) => [u, DAY] as const),
  ...["w", "week", "weeks"].map((u) => [u, 7 * DAY] as const),
]);

// "20m", "20 minutes", "an hour"; a word ("and", "am") is no duration
const DURATION = /^(?:(\d+) ?|(?:an?|one) )([a-z]+)$/;
const CLOCK =
  /^(?:(today|tomorrow) )?(at )?(\d{1,2})(?::(\d{2}))? ?(a\.?m\.?|p\.?m\.?)?(?: (today|tomorrow))?$/;

/**
 * A time typed after /remind or /dnd, in the browser's time zone: "in 20
 * minutes", "1 hour", "2h", "at 3pm", "at 15:30", "tomorrow" (9 AM),
 * "tomorrow at 9" or "until 5:30 pm". A clock time without a day is the next
 * one to come, and "at 3" without AM or PM is whichever of 3 AM and 3 PM
 * comes first. Null for anything else, or a time already past today.
 */
export function parseWhen(phrase: string, now: Date = new Date()): Date | null {
  const words = phrase
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/[.!]$/, "")
    .replace(/^(in|for|until|till) /, "");

  const duration = words.match(DURATION);
  if (duration) {
    const minutes = UNIT_MINUTES.get(duration[2]);
    const count = duration[1] === undefined ? 1 : Number(duration[1]);
    if (!minutes || count <= 0) return null;
    return addMinutes(now, count * minutes);
  }

  const tomorrowMorning = setHours(startOfDay(addDays(now, 1)), 9);
  if (words === "tomorrow") return tomorrowMorning;

  const clock = words.match(CLOCK);
  if (!clock) return null;
  const [, dayBefore, at, hourText, minuteText, meridiemText, dayAfter] = clock;
  if (dayBefore && dayAfter) return null;
  const day = dayBefore ?? dayAfter;
  const meridiem = meridiemText?.[0];
  // A number alone is no time: "/remind me to call 5 people"
  if (!at && !day && !meridiem && minuteText === undefined) return null;

  let hour = Number(hourText);
  const minute = Number(minuteText ?? 0);
  if (minute > 59) return null;
  if (meridiem) {
    if (hour < 1 || hour > 12) return null;
    hour = (hour % 12) + (meridiem === "p" ? 12 : 0);
  } else if (hour > 23) {
    return null;
  }

  const hours = meridiem || hour === 0 || hour >= 12 ? [hour] : [hour, hour + 12];
  const timeOn = (date: Date, h: number) =>
    setMinutes(setHours(startOfDay(date), h), minute);
  if (day === "tomorrow") return timeOn(addDays(now, 1), hours[0]);
  for (const h of hours) {
    const time = timeOn(now, h);
    if (time.getTime() > now.getTime()) return time;
  }
  return day === "today" ? null : timeOn(addDays(now, 1), hours[0]);
}

export type RemindArgs =
  /** at is null when no time was understood: the dialog asks for one */
  | { for: "me"; text: string; at: Date | null }
  /** "/remind #channel …" or "/remind @someone …": reminders are private */
  | { for: "other"; target: string }
  /** "/remind list": the user's pending reminders, shown only to them */
  | { for: "list" };

/**
 * "/remind me in 20 minutes to call Bo", "/remind me to call Bo at 3pm",
 * "/remind me tomorrow call Bo"; "me" may be left out. "/remind list" lists
 * them.
 */
export function parseRemindArgs(
  args: string,
  now: Date = new Date()
): RemindArgs {
  if (args.trim().toLowerCase() === "list") return { for: "list" };
  let words = args.trim().split(/\s+/).filter(Boolean);
  const first = words[0] ?? "";
  if (first.toLowerCase() === "me") words = words.slice(1);
  else if (/^[#@\uFFFC]/.test(first)) return { for: "other", target: first };

  const remind = (at: Date | null, text: string[]) => ({
    for: "me" as const,
    at,
    text: text.join(" "),
  });

  // "[when] to [text]"
  const to = words.findIndex((word) => word.toLowerCase() === "to");
  if (to > 0) {
    const at = parseWhen(words.slice(0, to).join(" "), now);
    if (at) return remind(at, words.slice(to + 1));
  }

  // "to [text] [when]", the longest time that fits
  const body = words[0]?.toLowerCase() === "to" ? words.slice(1) : words;
  for (let i = 1; i < body.length; i++) {
    const at = parseWhen(body.slice(i).join(" "), now);
    if (at) return remind(at, body.slice(0, i));
  }

  // "[when] [text]"
  for (let i = body.length - 1; i >= 1; i--) {
    const at = parseWhen(body.slice(0, i).join(" "), now);
    if (at) return remind(at, body.slice(i));
  }

  return remind(null, body);
}

export type DndArgs =
  /** "/dnd" alone: resume if paused, else pause for an hour */
  | { type: "toggle" }
  | { type: "off" }
  | { type: "until"; until: Date }
  | { type: "invalid" };

/** "/dnd", "/dnd 1 hour", "/dnd until 5pm", "/dnd tomorrow" or "/dnd off" */
export function parseDndArgs(args: string, now: Date = new Date()): DndArgs {
  const trimmed = args.trim().toLowerCase();
  if (!trimmed) return { type: "toggle" };
  if (/^(off|resume|stop|end)$/.test(trimmed)) return { type: "off" };
  const until = parseWhen(trimmed, now);
  return until ? { type: "until", until } : { type: "invalid" };
}

/** The most names /who lists before "and N others" */
export const WHO_LIMIT = 20;

/** /who's list: "Ana (you), Bo Diaz and Cy", or "…, and 12 others" */
export function whoList(you: string | null, others: string[]): string {
  const names = [
    ...(you ? [`${you} (you)`] : []),
    ...[...others].sort((a, b) => a.localeCompare(b)),
  ];
  if (names.length > WHO_LIMIT) {
    const more = names.length - WHO_LIMIT;
    return `${names.slice(0, WHO_LIMIT).join(", ")} and ${more} ${more === 1 ? "other" : "others"}`;
  }
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** "/join #design", "/join design" or "/join #\"release planning\"" */
export function parseChannelArg(args: string): string {
  return args
    .trim()
    .replace(/^#/, "")
    .replace(/^"(.*)"$/, "$1")
    .trim();
}

export type OpenArgs =
  | { type: "none" }
  /** "@bo", or a picked mention chip (U+FFFC): read with takePeople */
  | { type: "people" }
  | { type: "channel"; name: string };

/** "/open #design", "/open design", "/open @bo" or a mention chip */
export function parseOpenArgs(args: string): OpenArgs {
  const trimmed = args.replace(/\u00a0/g, " ").trim();
  if (!trimmed) return { type: "none" };
  if (/^[@\uFFFC]/.test(trimmed)) return { type: "people" };
  const name = parseChannelArg(trimmed);
  return name ? { type: "channel", name } : { type: "none" };
}

export interface SlashPerson {
  id: number;
  name: string;
}

/**
 * The names of the composer's attachments, in order: a mention chip's
 * person, null for any other attachment (a picture). Trix's text has one
 * U+FFFC for each.
 */
export function attachmentMentionNames(html: string): (string | null)[] {
  const wrapper = parseHtmlInert(html);
  return Array.from(
    wrapper.querySelectorAll<HTMLElement>("figure[data-trix-attachment]")
  ).map((figure) => {
    let mention = figure.querySelector(".mention")?.textContent ?? null;
    if (mention === null) {
      try {
        const data = JSON.parse(figure.dataset.trixAttachment ?? "{}");
        if (data.contentType === "text/x-mention" && data.content) {
          mention = parseHtmlInert(data.content).textContent;
        }
      } catch {
        // Not a mention
      }
    }
    return mention === null ? null : mention.trim().replace(/^@/, "");
  });
}

/**
 * The people at the start of /invite's or /msg's arguments: mention chips
 * (U+FFFC, named by `chipNames`) and typed "@names". A typed name is the
 * longest full name it starts with, else one person's first name or name
 * without spaces ("@bo", "@bosmith"). `rest` is what follows them, e.g.
 * /msg's text.
 */
export function takePeople(
  args: string,
  chipNames: (string | null)[],
  people: SlashPerson[]
): { found: SlashPerson[]; unknown: string[]; rest: string } {
  const found: SlashPerson[] = [];
  const unknown: string[] = [];
  const add = (person: SlashPerson) => {
    if (!found.some((other) => other.id === person.id)) found.push(person);
  };
  const lower = (name: string) => name.toLowerCase();
  let rest = args.replace(/\u00a0/g, " ").trimStart();
  let chip = 0;

  while (rest) {
    if (rest[0] === "\uFFFC") {
      const name = chipNames[chip++];
      rest = rest.slice(1);
      if (name === null || name === undefined) break;
      const person = people.find((p) => lower(p.name) === lower(name));
      if (person) add(person);
      else unknown.push(name);
    } else if (rest[0] === "@") {
      const after = rest.slice(1);
      const typed = lower(after);
      let best: SlashPerson | null = null;
      for (const person of people) {
        const name = lower(person.name);
        const end = typed[name.length];
        if (
          name &&
          typed.startsWith(name) &&
          (end === undefined || /[\s,.;:!?]/.test(end)) &&
          (!best || name.length > best.name.length)
        ) {
          best = person;
        }
      }
      if (best) {
        add(best);
        rest = after.slice(best.name.length);
      } else {
        const word = after.match(/^[^\s,]*/)?.[0] ?? "";
        const w = lower(word);
        const compact = people.filter(
          (p) => lower(p.name).replace(/\s+/g, "") === w
        );
        const firstName = people.filter(
          (p) => lower(p.name).split(/\s+/)[0] === w
        );
        const person =
          compact.length === 1
            ? compact[0]
            : firstName.length === 1
              ? firstName[0]
              : null;
        if (person && w) add(person);
        else unknown.push(`@${word}`);
        rest = after.slice(word.length);
      }
    } else {
      break;
    }
    rest = rest.replace(/^[\s,]+/, "");
  }

  return { found, unknown, rest: rest.trim() };
}
