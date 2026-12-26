// Lucide icon SVG paths (copied from icon_replacer.js)
export const LUCIDE_ICONS: Record<string, string> = {
  bold: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 4h8a4 4 0 0 1 4 4 4 4 0 0 1-4 4H6z"/><path d="M6 12h9a4 4 0 0 1 4 4 4 4 0 0 1-4 4H6z"/></svg>`,
  italic: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="19" y1="4" x2="10" y2="4"/><line x1="14" y1="20" x2="5" y2="20"/><line x1="15" y1="4" x2="9" y2="20"/></svg>`,
  strikethrough: `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-strikethrough-icon lucide-strikethrough"><path d="M16 4H9a3 3 0 0 0-2.83 4"/><path d="M14 12a4 4 0 0 1 0 8H6"/><line x1="4" x2="20" y1="12" y2="12"/></svg>`,
  link: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>`,
  code: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>`,
  list: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>`,
  "list-ordered": `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="10" y1="6" x2="21" y2="6"/><line x1="10" y1="12" x2="21" y2="12"/><line x1="10" y1="18" x2="21" y2="18"/><path d="M4 6h1v4h-1"/><path d="M4 10h2"/><path d="M6 18H4c0-1 2-2 2-3s-1-1.5-2-1"/></svg>`,
  attach: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>`,
  // lucide send-horizontal
  // lucide check, the send button while a message is being edited
  check: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>`,
  send: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.714 3.048a.498.498 0 0 0-.683.627l2.843 7.627a2 2 0 0 1 0 1.396l-2.842 7.627a.498.498 0 0 0 .682.627l18-8.5a.5.5 0 0 0 0-.904z"/><path d="M6 12h16"/></svg>`,
  // lucide smile, the emoji picker button
  smile: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><line x1="9" x2="9.01" y1="9" y2="9"/><line x1="15" x2="15.01" y1="9" y2="9"/></svg>`,
  // lucide a-large-small, the phone's text formatting button
  "text-format": `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 16 2.536-7.328a1.02 1.02 1 0 1 1.928 0L22 16"/><path d="M15.697 14h5.606"/><path d="m2 16 4.039-9.69a.5.5 0 0 1 .923 0L11 16"/><path d="M3.304 13h6.392"/></svg>`,
};

// Map Trix button classes/attributes to Lucide icon names (from icon_replacer.js)
export const TRIX_ICON_MAP: Record<string, string> = {
  "trix-button--icon-bold": "bold",
  "trix-button--icon-italic": "italic",
  "trix-button--icon-strike": "strikethrough",
  "trix-button--icon-link": "link",
  "trix-button--icon-code": "code",
  "trix-button--icon-bullet": "list",
  "trix-button--icon-number": "list-ordered",
  "trix-button--icon-attach": "attach",
};

/**
 * Find the toolbar element for a given editor
 */
export function findToolbar(editor: HTMLElement): HTMLElement | null {
  let toolbar = editor.previousElementSibling as HTMLElement | null;
  if (!toolbar || toolbar.tagName !== "TRIX-TOOLBAR") {
    toolbar = editor.parentElement?.querySelector("trix-toolbar") || null;
  }
  return toolbar;
}

/**
 * Replace Trix toolbar icons with Lucide icons
 */
export function replaceIconsInToolbar(
  toolbar: HTMLElement,
  onLinkButtonReady: (button: HTMLElement) => void
): void {
  const buttons = toolbar.querySelectorAll<HTMLButtonElement>(".trix-button");

  buttons.forEach((button) => {
    let iconName: string | null = null;

    // Check button classes first
    for (const [trixClass, lucideIcon] of Object.entries(TRIX_ICON_MAP)) {
      if (button.classList.contains(trixClass)) {
        iconName = lucideIcon;
        break;
      }
    }

    // If not found by class, check data-trix-attribute
    if (!iconName) {
      const attribute = button.getAttribute("data-trix-attribute");
      if (attribute) {
        iconName = LUCIDE_ICONS[attribute]
          ? attribute
          : TRIX_ICON_MAP[`trix-button--icon-${attribute}`] || null;
      }
    }

    // Replace the icon if we found a match
    if (iconName && LUCIDE_ICONS[iconName]) {
      const existingIcon = button.querySelector("svg");
      if (existingIcon) {
        existingIcon.remove();
      }

      button.textContent = "";
      button.insertAdjacentHTML("afterbegin", LUCIDE_ICONS[iconName]);
    }

    // Allow caller to hook into the link button
    const action = button.getAttribute("data-trix-action");
    const attribute = button.getAttribute("data-trix-attribute");
    if (
      action === "link" ||
      (attribute === "href" &&
        button.classList.contains("trix-button--icon-link"))
    ) {
      onLinkButtonReady(button);
    }
  });
}

/**
 * Remove unwanted buttons from the toolbar
 */
export function removeUnwantedButtons(toolbar: HTMLElement): void {
  const buttonsToRemove = [
    ".trix-button--icon-heading-1",
    ".trix-button--icon-heading-2",
    ".trix-button--icon-quote",
    ".trix-button--icon-decrease-nesting-level",
    ".trix-button--icon-increase-nesting-level",
    ".trix-button--icon-undo",
    ".trix-button--icon-redo",
  ];

  buttonsToRemove.forEach((selector) => {
    const buttons = toolbar.querySelectorAll(selector);
    buttons.forEach((button) => {
      button.remove();
    });
  });

  const allButtons =
    toolbar.querySelectorAll<HTMLButtonElement>(".trix-button");
  allButtons.forEach((button) => {
    const action = button.getAttribute("data-trix-action");
    const attribute = button.getAttribute("data-trix-attribute");

    if (action && action.includes("heading")) {
      button.remove();
    }

    if (attribute && attribute.startsWith("heading")) {
      button.remove();
    }
  });
}

/**
 * Trix puts the attach button last in the row, in its own group. Move the
 * link button in front of it and the group straight after the text tools, so
 * every composer has bold, italic, strike, link, attach, then the block tools.
 * Keeping link and attach in one group lets the phone stylesheet pin them
 * together while the row scrolls.
 */
export function placeAttachButtonAfterLink(toolbar: HTMLElement): void {
  const attach = toolbar.querySelector<HTMLElement>(
    ".trix-button--icon-attach"
  );
  const link = toolbar.querySelector<HTMLElement>(".trix-button--icon-link");
  const fileTools = attach?.closest<HTMLElement>(
    ".trix-button-group--file-tools"
  );
  if (!attach || !link || !fileTools) return;

  const textTools = link.closest(".trix-button-group");
  attach.before(link);
  if (textTools && textTools !== fileTools) {
    textTools.after(fileTools);
  }
}

export const EMOJI_BUTTON_SELECTOR = "[data-composer-emoji-button]";

/**
 * The emoji button, in its own group straight after link and attach. The
 * editor opens the picker on its click. On a phone it moves into the "Aa"
 * menu with the formatting buttons (see setupFormatMenu): the row has no
 * room left for another 44px button at 360px.
 */
export function insertEmojiButton(toolbar: HTMLElement): void {
  if (toolbar.querySelector(EMOJI_BUTTON_SELECTOR)) return;
  const row = toolbar.querySelector<HTMLElement>(".trix-button-row");
  if (!row) return;

  const group = document.createElement("span");
  group.className = "trix-button-group trix-button-group--emoji-tools";
  const button = document.createElement("button");
  button.type = "button";
  button.className = "trix-button trix-button--icon-emoji";
  button.title = "Emoji";
  button.setAttribute("aria-label", "Emoji");
  button.setAttribute("aria-haspopup", "dialog");
  button.setAttribute("aria-expanded", "false");
  button.setAttribute("data-composer-emoji-button", "");
  // Out of the tab order like Trix's own buttons
  button.tabIndex = -1;
  button.innerHTML = LUCIDE_ICONS.smile;
  group.appendChild(button);

  const fileTools = row.querySelector(".trix-button-group--file-tools");
  if (fileTools) fileTools.after(group);
  else row.appendChild(group);
}

/**
 * Hide the default Trix link dialog
 */
export function hideDefaultLinkDialog(toolbar: HTMLElement): void {
  const linkDialog = toolbar.querySelector<HTMLElement>(".trix-dialog--link");
  if (linkDialog) {
    linkDialog.style.display = "none";
  }

  const linkInputs = toolbar.querySelectorAll<HTMLInputElement>(
    'input[type="url"], input[name*="link"], input[data-trix-input]'
  );
  linkInputs.forEach((input) => {
    const dialog = input.closest(".trix-dialog") as HTMLElement | null;
    if (dialog) {
      dialog.style.display = "none";
    }
  });
}

/**
 * Inject a send button into the toolbar (mobile only)
 */
export function injectSendButton(
  editor: HTMLElement,
  toolbar: HTMLElement,
  sendButtonTemplateSelector: string
): void {
  if (toolbar.querySelector("[data-trix-send-button]")) {
    return;
  }

  const buttonRow = toolbar.querySelector<HTMLElement>(".trix-button-row");
  if (!buttonRow) {
    return;
  }

  const container = editor.parentElement;
  if (!container) return;

  // Check if template exists (for reference), but create button programmatically
  // React doesn't populate template.content immediately, so we create the button directly
  const template = container.querySelector<HTMLTemplateElement>(
    sendButtonTemplateSelector
  );

  if (!template) {
    return;
  }

  // Create the button element programmatically since React doesn't populate template.content immediately
  // Only show on mobile - check here as well to be safe
  const isMobile =
    /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
      navigator.userAgent
    ) ||
    (typeof window !== "undefined" &&
      window.matchMedia("(max-width: 768px)").matches);

  if (!isMobile) {
    return;
  }

  const buttonElement = document.createElement("button");
  buttonElement.type = "submit";
  buttonElement.className =
    "bg-parletto-plum hover:bg-parletto-plum/90 text-off-white font-medium p-2 rounded-full transition-colors flex items-center justify-center shadow-sm hover:shadow-md cursor-pointer";
  buttonElement.setAttribute("data-trix-send-button", "true");
  buttonElement.setAttribute("aria-label", "Send message");

  // Icon only (no text); the aria-label above is the accessible name
  buttonElement.innerHTML = LUCIDE_ICONS.send;

  if (buttonElement) {
    // Ensure the button submits the form
    // Find the form that contains the editor
    let form = editor.closest("form");
    if (!form) {
      // Fallback: look for form in parent elements
      let parent: HTMLElement | null = editor.parentElement;
      while (parent && !form) {
        if (parent.tagName === "FORM") {
          form = parent as HTMLFormElement;
        } else {
          parent = parent.parentElement;
        }
      }
    }

    // A tap leaves the focus in the composer, so the keyboard stays up for
    // the next message, as in Slack. Taking the focus closed it after every
    // send. Keyboard users still reach the button with Tab.
    buttonElement.addEventListener("mousedown", (event) => {
      event.preventDefault();
    });

    if (form) {
      buttonElement.addEventListener("click", (event) => {
        event.preventDefault();
        // Trigger form submission
        const submitEvent = new Event("submit", {
          bubbles: true,
          cancelable: true,
        });
        form!.dispatchEvent(submitEvent);
      });
    }

    buttonRow.appendChild(buttonElement);
  }
}

/**
 * Name the injected send button "Schedule" while the composer has a send
 * time set, and back again. It keeps the plain send icon: Send later next to
 * it has the clock, and two clocks side by side read as the same button.
 */
export function setSendButtonScheduled(
  button: HTMLButtonElement,
  scheduled: boolean
): void {
  const label = scheduled ? "Schedule" : "Send message";
  button.setAttribute("aria-label", label);
  button.title = scheduled ? label : "";
  button.toggleAttribute("data-scheduled", scheduled);
}

/**
 * While the composer edits a message (phones, PCORE-764) the send button
 * saves it: a check mark named "Save", as in Slack, and back again.
 */
export function setSendButtonEditing(
  button: HTMLButtonElement,
  editing: boolean
): void {
  if (button.hasAttribute("data-editing") === editing) return;
  button.setAttribute(
    "aria-label",
    editing
      ? "Save"
      : button.hasAttribute("data-scheduled")
        ? "Schedule"
        : "Send message"
  );
  button.toggleAttribute("data-editing", editing);
  button.innerHTML = editing ? LUCIDE_ICONS.check : LUCIDE_ICONS.send;
}

/**
 * Add an empty slot at the end of the toolbar row, before the send button if
 * there is one, for the composer's own actions. Returns the
 * existing slot if the toolbar already has one.
 */
export function insertActionsSlot(toolbar: HTMLElement): HTMLElement | null {
  const buttonRow = toolbar.querySelector<HTMLElement>(".trix-button-row");
  if (!buttonRow) return null;

  const existing = buttonRow.querySelector<HTMLElement>(
    "[data-composer-actions]"
  );
  if (existing) return existing;

  const slot = document.createElement("div");
  slot.setAttribute("data-composer-actions", "true");
  buttonRow.insertBefore(
    slot,
    buttonRow.querySelector("[data-trix-send-button]")
  );
  return slot;
}

/**
 * Give each toolbar button its accessible name (Trix's title, which the
 * replaced icons no longer back up) and, for the formats it toggles, an
 * aria-pressed that follows Trix's own "trix-active" class. Returns
 * the teardown.
 */
export function syncToolbarButtonStates(toolbar: HTMLElement): () => void {
  const toggles = () =>
    toolbar.querySelectorAll<HTMLButtonElement>(
      ".trix-button[data-trix-attribute]:not([data-trix-attribute='href'])"
    );

  toolbar.querySelectorAll<HTMLButtonElement>(".trix-button").forEach((button) => {
    const title = button.getAttribute("title");
    if (title && !button.hasAttribute("aria-label")) {
      button.setAttribute("aria-label", title);
    }
  });

  const update = () => {
    toggles().forEach((button) => {
      const pressed = String(button.classList.contains("trix-active"));
      if (button.getAttribute("aria-pressed") !== pressed) {
        button.setAttribute("aria-pressed", pressed);
      }
    });
  };
  update();

  if (typeof MutationObserver === "undefined") return () => {};
  const observer = new MutationObserver(update);
  observer.observe(toolbar, {
    attributes: true,
    attributeFilter: ["class"],
    subtree: true,
  });
  return () => observer.disconnect();
}
