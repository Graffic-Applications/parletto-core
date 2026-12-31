import type { Message } from "../../types";

/** Marks a message's "Add reaction" button, the one the shortcut opens. */
export const REACTION_TRIGGER_ATTR = "data-reaction-picker-trigger";

/** Dispatched on that button to open its picker from the keyboard. */
export const OPEN_REACTION_PICKER_EVENT = "parletto:open-reaction-picker";

export interface OpenReactionPickerDetail {
  /** Where focus goes when the picker closes: the composer */
  returnFocusTo: HTMLElement | null;
}

/**
 * Slack's Cmd/Ctrl+Shift+\: react to the newest message. Matched on
 * `event.code` so it works where \ needs another key or sits elsewhere.
 */
export function shouldReactToLatestOnKey(event: KeyboardEvent): boolean {
  if (event.code !== "Backslash") return false;
  if (!(event.metaKey || event.ctrlKey) || !event.shiftKey || event.altKey) {
    return false;
  }
  return !event.isComposing && !event.defaultPrevented;
}

/**
 * Opens the hover toolbar's reaction picker on the newest message in
 * `messages` (oldest first) shown in `container`, skipping deleted ones and
 * any without the toolbar (system lines, blocked users). True if it opened.
 */
export function openReactionPickerOnLatest(
  container: HTMLElement | null | undefined,
  messages: Message[],
  returnFocusTo: HTMLElement | null
): boolean {
  if (!container) return false;
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i];
    if (message.deleted) continue;
    const row = container.querySelector<HTMLElement>(
      `[data-message-id="${message.id}"]`
    );
    const trigger = row?.querySelector<HTMLElement>(`[${REACTION_TRIGGER_ATTR}]`);
    if (!row || !trigger) continue;
    row.scrollIntoView?.({ block: "nearest" });
    trigger.dispatchEvent(
      new CustomEvent<OpenReactionPickerDetail>(OPEN_REACTION_PICKER_EVENT, {
        detail: { returnFocusTo },
      })
    );
    return true;
  }
  return false;
}
