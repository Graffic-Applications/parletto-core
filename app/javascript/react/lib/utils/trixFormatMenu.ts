import { LUCIDE_ICONS } from "./trixToolbarIcons";

// Phones, below Tailwind's sm breakpoint (same as AppToaster)
export const FORMAT_MENU_QUERY = "(max-width: 639px)";

// The Trix groups whose buttons move into the menu: bold, italic and strike;
// code and the two lists; and the emoji button. Link sits with attach in the
// file tools by then.
const GROUPED = ["text-tools", "block-tools", "emoji-tools"];

/**
 * On a phone the formatting buttons don't fit in one row beside link,
 * attach, the composer's own buttons and send at 44px each, so they go
 * behind one "Aa" button that opens them in a small popover above it.
 *
 * The popover holds Trix's own buttons, so it stays inside trix-toolbar
 * (Trix handles their clicks and active state from there), but outside the
 * button row, which scrolls and so clips. It is position: fixed to get past
 * the editor container's overflow-hidden.
 *
 * Follows the media query; on a wider screen the row is left as Trix and
 * the other toolbar setup made it. Returns a cleanup that puts it back.
 */
export function setupFormatMenu(
  toolbar: HTMLElement,
  query: MediaQueryList = window.matchMedia(FORMAT_MENU_QUERY)
): () => void {
  let teardown: (() => void) | null = null;
  const apply = () => {
    if (query.matches && !teardown) teardown = groupFormatButtons(toolbar);
    if (!query.matches && teardown) {
      teardown();
      teardown = null;
    }
  };
  apply();
  query.addEventListener?.("change", apply);
  return () => {
    query.removeEventListener?.("change", apply);
    teardown?.();
    teardown = null;
  };
}

function groupFormatButtons(toolbar: HTMLElement): (() => void) | null {
  const row = toolbar.querySelector<HTMLElement>(".trix-button-row");
  if (!row) return null;

  const buttons = GROUPED.flatMap((name) =>
    [
      ...toolbar.querySelectorAll<HTMLElement>(
        `.trix-button-group--${name} .trix-button`
      ),
    ].map((button) => ({ button, home: button.parentElement! }))
  );
  if (!buttons.length) return null;

  const menuId = `trix-format-menu-${Math.random().toString(36).slice(2)}`;

  const group = document.createElement("span");
  group.className = "trix-button-group trix-button-group--format-menu";
  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "trix-button trix-button--icon-format";
  toggle.setAttribute("aria-label", "Text formatting");
  toggle.title = "Text formatting";
  toggle.setAttribute("aria-controls", menuId);
  toggle.setAttribute("aria-expanded", "false");
  toggle.innerHTML = LUCIDE_ICONS["text-format"];
  group.appendChild(toggle);
  row.prepend(group);

  const menu = document.createElement("div");
  menu.id = menuId;
  menu.className = "trix-format-menu";
  menu.setAttribute("role", "group");
  menu.setAttribute("aria-label", "Text formatting");
  menu.hidden = true;
  // Trix leaves its buttons out of the tab order; in the menu Tab reaches them
  buttons.forEach(({ button }) => {
    button.tabIndex = 0;
    menu.appendChild(button);
  });
  row.after(menu);

  const menuButtons = () => [...menu.querySelectorAll<HTMLElement>("button")];

  // Above the Aa button, or below it with no room above, inside the
  // viewport. A transformed ancestor (the channel column slides in) is the
  // containing block of a fixed element, so place it at 0,0 first and take
  // off where that lands.
  const place = () => {
    menu.style.left = "0px";
    menu.style.top = "0px";
    const origin = menu.getBoundingClientRect();
    const anchor = toggle.getBoundingClientRect();
    const { clientWidth, clientHeight } = document.documentElement;
    const left = Math.max(
      8,
      Math.min(anchor.left, clientWidth - origin.width - 8)
    );
    let top = anchor.top - origin.height - 4;
    if (top < 8) top = Math.min(anchor.bottom + 4, clientHeight - origin.height);
    menu.style.left = `${left - origin.left}px`;
    menu.style.top = `${top - origin.top}px`;
  };

  const isOpen = () => !menu.hidden;
  const open = (focusFirst: boolean) => {
    menu.hidden = false;
    toggle.setAttribute("aria-expanded", "true");
    place();
    if (focusFirst) menuButtons()[0]?.focus();
  };
  const close = (returnFocus: boolean) => {
    if (!isOpen()) return;
    menu.hidden = true;
    toggle.setAttribute("aria-expanded", "false");
    if (returnFocus) toggle.focus();
  };

  // Keep the editor focused (and a phone's keyboard up) when the button is
  // tapped, as Trix does for its own buttons
  const handleToggleMouseDown = (event: MouseEvent) => event.preventDefault();
  // Opened from the keyboard (detail 0), focus moves into the menu
  const handleToggleClick = (event: MouseEvent) => {
    event.preventDefault();
    if (isOpen()) close(false);
    else open(event.detail === 0);
  };

  // Arrow keys move along the buttons, Home and End jump to the ends,
  // Escape closes and returns to the Aa button
  const handleMenuKeyDown = (event: KeyboardEvent) => {
    const items = menuButtons();
    const index = items.indexOf(document.activeElement as HTMLElement);
    const step: Record<string, number> = {
      ArrowRight: 1,
      ArrowDown: 1,
      ArrowLeft: -1,
      ArrowUp: -1,
    };
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close(true);
    } else if (event.key in step && index >= 0) {
      event.preventDefault();
      items[(index + step[event.key] + items.length) % items.length].focus();
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      items[event.key === "Home" ? 0 : items.length - 1].focus();
    }
  };
  // Trix acts on its buttons' mousedown alone, so Enter or Space on one
  // (a click with detail 0) passes a mousedown on. Trix then toggles the
  // format and focuses the editor, which closes the menu.
  const handleMenuClick = (event: MouseEvent) => {
    const button = (event.target as Element).closest?.("button");
    // The emoji button opens the picker in place of the menu
    if (button?.matches("[data-composer-emoji-button]")) {
      close(false);
      return;
    }
    if (event.detail !== 0 || !button || !menu.contains(button)) return;
    button.dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true, cancelable: true })
    );
  };
  const handleToggleKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape" && isOpen()) {
      event.preventDefault();
      close(false);
    }
  };

  // Touching anywhere else closes it, as does tabbing out of it
  const handlePointerDown = (event: Event) => {
    const target = event.target as Node;
    if (isOpen() && !menu.contains(target) && !toggle.contains(target))
      close(false);
  };
  const handleFocusOut = (event: FocusEvent) => {
    const next = event.relatedTarget as Node | null;
    if (next && !menu.contains(next) && !toggle.contains(next)) close(false);
  };
  const handleResize = () => {
    if (isOpen()) place();
  };

  toggle.addEventListener("mousedown", handleToggleMouseDown);
  toggle.addEventListener("click", handleToggleClick);
  toggle.addEventListener("keydown", handleToggleKeyDown);
  menu.addEventListener("keydown", handleMenuKeyDown);
  menu.addEventListener("click", handleMenuClick);
  menu.addEventListener("focusout", handleFocusOut);
  document.addEventListener("mousedown", handlePointerDown);
  document.addEventListener("touchstart", handlePointerDown);
  window.addEventListener("resize", handleResize);

  return () => {
    document.removeEventListener("mousedown", handlePointerDown);
    document.removeEventListener("touchstart", handlePointerDown);
    window.removeEventListener("resize", handleResize);
    buttons.forEach(({ button, home }) => {
      button.tabIndex = -1;
      home.appendChild(button);
    });
    menu.remove();
    group.remove();
  };
}
