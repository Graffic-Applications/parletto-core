import React, { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";
import { isMacPlatform } from "../../lib/hooks/useQuickSwitcherShortcut";
import { SLASH_COMMANDS } from "../../lib/utils/slashCommands";

/** "Mod" is Cmd on macOS and Ctrl elsewhere, "Alt" is Option on macOS */
export type ShortcutKey = string;

export interface KeyboardShortcut {
  /** Each entry is one way to press it; its keys are held together */
  combos: ShortcutKey[][];
  /** In place of combos on macOS, where the keys differ */
  macCombos?: ShortcutKey[][];
  description: string;
}

export interface KeyboardShortcutSection {
  title: string;
  shortcuts: KeyboardShortcut[];
}

/** Every shortcut the app has. Add a line here with a new one. */
export const KEYBOARD_SHORTCUTS: KeyboardShortcutSection[] = [
  {
    title: "General",
    shortcuts: [
      {
        combos: [["Mod", "K"]],
        description: "Jump to a channel or direct message",
      },
      {
        combos: [["Alt", "↑"], ["Alt", "↓"]],
        description: "Open the channel above or below in the sidebar",
      },
      {
        combos: [["Alt", "Shift", "↑"], ["Alt", "Shift", "↓"]],
        description: "Open the previous or next unread channel or direct message",
      },
      {
        combos: [["F6"], ["Shift", "F6"]],
        description:
          "Move focus to the next or previous section: sidebar, messages, composer, thread",
      },
      { combos: [["Mod", "Shift", "A"]], description: "Open Unreads" },
      { combos: [["Mod", "Shift", "T"]], description: "Open Threads" },
      { combos: [["Mod", "Shift", "M"]], description: "Open Your Mentions" },
      { combos: [["Mod", "Shift", "S"]], description: "Open Saved" },
      { combos: [["Mod", "Shift", "D"]], description: "Open Drafts" },
      {
        combos: [["Mod", "N"], ["Mod", "Alt", "N"]],
        description: "New message",
      },
      {
        combos: [["Mod", "Shift", "K"]],
        description: "Open or start a direct message",
      },
      { combos: [["Mod", "Shift", "L"]], description: "Browse channels" },
      { combos: [["Mod", "Shift", "Y"]], description: "Set a status" },
      { combos: [["Mod", "Shift", "E"]], description: "Open People" },
      { combos: [["Mod", ","]], description: "Open Preferences" },
      { combos: [["Mod", "G"]], description: "Search messages" },
      {
        combos: [["Mod", "F"]],
        description: "Search the open channel or direct message",
      },
      {
        combos: [["Alt", "←"]],
        macCombos: [["Mod", "["]],
        description: "Go back",
      },
      {
        combos: [["Alt", "→"]],
        macCombos: [["Mod", "]"]],
        description: "Go forward",
      },
      {
        combos: [["Mod", "Shift", "I"]],
        description: "Open or close the channel's or direct message's details",
      },
      {
        combos: [["Mod", "."]],
        description: "Close the thread or details",
      },
      { combos: [["Esc"]], description: "Mark the channel as read" },
      { combos: [["Shift", "Esc"]], description: "Mark all as read" },
      {
        combos: [["Alt", "Click"]],
        description: "Mark the channel unread from a message",
      },
      {
        combos: [["?"], ["Mod", "/"]],
        description: "Show keyboard shortcuts",
      },
      {
        combos: [["Esc"]],
        description: "Close a dialog, menu or thread",
      },
    ],
  },
  {
    title: "Composer",
    shortcuts: [
      { combos: [["Enter"]], description: "Send the message" },
      { combos: [["Shift", "Enter"]], description: "Start a new line" },
      {
        combos: [["↑"]],
        description: "Edit your last message, when the composer is empty",
      },
      {
        combos: [["Mod", "Shift", "\\"]],
        description: "React to the latest message, or the latest reply in a thread",
      },
      { combos: [["@"]], description: "Mention someone or a group" },
      {
        combos: [["/"]],
        description: "Use a slash command, at the start of a message",
      },
      {
        combos: [["```"]],
        description: "Start a code block, at the start of a line",
      },
      {
        combos: [["1."]],
        description: "Start a numbered list: type it and a space at the start of a line",
      },
      {
        combos: [["*"], ["-"]],
        description: "Start a bulleted list: type it and a space at the start of a line",
      },
      { combos: [["Mod", "B"]], description: "Bold" },
      { combos: [["Mod", "I"]], description: "Italic" },
      { combos: [["Mod", "Shift", "X"]], description: "Strikethrough" },
      { combos: [["Mod", "Shift", "C"]], description: "Code" },
      { combos: [["Mod", "Alt", "Shift", "C"]], description: "Code block" },
      { combos: [["Mod", "Shift", "U"]], description: "Add a link" },
      { combos: [["Mod", "Shift", "8"]], description: "Bulleted list" },
      { combos: [["Mod", "Shift", "7"]], description: "Numbered list" },
      { combos: [["Mod", "Shift", "9"]], description: "Quote" },
      { combos: [["Mod", "U"]], description: "Upload a file" },
      {
        combos: [["Mod", "Shift", "V"]],
        description: "Paste as plain text, without the formatting",
      },
    ],
  },
  {
    title: "Messages",
    shortcuts: [
      {
        combos: [["Shift", "Tab"]],
        description: "Focus the latest message, from the composer",
      },
      {
        combos: [["↑"], ["↓"]],
        description: "Move to the older or newer message",
      },
      {
        combos: [["Home"], ["End"]],
        description: "Move to the first or last loaded message",
      },
      { combos: [["Esc"], ["Tab"]], description: "Back to the composer" },
      { combos: [["E"]], description: "Edit the focused message, if it's yours" },
      { combos: [["R"]], description: "React to the focused message" },
      { combos: [["T"]], description: "Open the focused message's thread" },
      { combos: [["P"]], description: "Pin or unpin the focused message" },
      { combos: [["A"]], description: "Save the focused message, or unsave it" },
      {
        combos: [["M"], ["U"]],
        description: "Mark unread from the focused message",
      },
      { combos: [["S"], ["F"]], description: "Forward the focused message" },
      {
        combos: [["Delete"], ["Backspace"]],
        description: "Delete the focused message, if it's yours",
      },
    ],
  },
  {
    title: "Suggestions and channel search",
    shortcuts: [
      { combos: [["↑"], ["↓"]], description: "Move through the list" },
      { combos: [["Enter"], ["Tab"]], description: "Pick the highlighted one" },
      { combos: [["Esc"]], description: "Close the list" },
    ],
  },
];

/** How a key is shown: ⌘ and ⌥ on macOS, Ctrl and Alt elsewhere */
export const formatShortcutKey = (key: ShortcutKey, isMac: boolean): string => {
  if (key === "Mod") return isMac ? "⌘" : "Ctrl";
  if (key === "Alt") return isMac ? "⌥" : "Alt";
  return key;
};

const kbdClass =
  "inline-flex min-w-6 items-center justify-center rounded border border-gray-300 bg-gray-50 px-1.5 py-0.5 font-mono text-xs text-gray-700";

const Combo: React.FC<{ keys: ShortcutKey[]; isMac: boolean }> = ({
  keys,
  isMac,
}) => (
  <kbd className="inline-flex items-center gap-1">
    {keys.map((key, i) => (
      <React.Fragment key={key}>
        {i > 0 && (
          <span className="text-xs text-gray-400" aria-hidden="true">
            +
          </span>
        )}
        <kbd className={kbdClass}>{formatShortcutKey(key, isMac)}</kbd>
      </React.Fragment>
    ))}
  </kbd>
);

const Row: React.FC<{ keys: React.ReactNode; description: React.ReactNode }> = ({
  keys,
  description,
}) => (
  <div className="flex items-center justify-between gap-4 py-1.5">
    <dt className="text-sm text-gray-700">{description}</dt>
    <dd className="flex shrink-0 items-center gap-1.5">{keys}</dd>
  </div>
);

interface KeyboardShortcutsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export const KeyboardShortcutsDialog: React.FC<KeyboardShortcutsDialogProps> = ({
  open,
  onOpenChange,
}) => {
  const [isMac] = useState(isMacPlatform);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] supports-[height:100dvh]:max-h-[85dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogDescription>
            Press ? or {formatShortcutKey("Mod", isMac)}+/ to open this list.
          </DialogDescription>
        </DialogHeader>
        {KEYBOARD_SHORTCUTS.map((section) => (
          <section key={section.title} aria-label={section.title}>
            <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500">
              {section.title}
            </h3>
            <dl className="divide-y divide-gray-100">
              {section.shortcuts.map((shortcut) => (
                <Row
                  key={shortcut.description}
                  description={shortcut.description}
                  keys={(
                    (isMac && shortcut.macCombos) ||
                    shortcut.combos
                  ).map((combo, i) => (
                    <React.Fragment key={combo.join("+")}>
                      {i > 0 && (
                        <span className="text-xs text-gray-400">or</span>
                      )}
                      <Combo keys={combo} isMac={isMac} />
                    </React.Fragment>
                  ))}
                />
              ))}
            </dl>
          </section>
        ))}
        {/* From the composer's own list, so the two can't drift */}
        <section aria-label="Slash commands">
          <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500">
            Slash commands
          </h3>
          <dl className="divide-y divide-gray-100">
            {SLASH_COMMANDS.map((command) => (
              <Row
                key={command.name}
                description={command.hint}
                keys={
                  <code className="font-mono text-xs text-gray-700">
                    /{command.name}
                    {command.args ? ` ${command.args}` : ""}
                  </code>
                }
              />
            ))}
          </dl>
        </section>
      </DialogContent>
    </Dialog>
  );
};
