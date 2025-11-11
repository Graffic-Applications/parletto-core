// Lucide icon SVG paths
const LUCIDE_ICONS = {
  bold: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 4h8a4 4 0 0 1 4 4 4 4 0 0 1-4 4H6z"/><path d="M6 12h9a4 4 0 0 1 4 4 4 4 0 0 1-4 4H6z"/></svg>`,
  italic: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="19" y1="4" x2="10" y2="4"/><line x1="14" y1="20" x2="5" y2="20"/><line x1="15" y1="4" x2="9" y2="20"/></svg>`,
  strikethrough: `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-strikethrough-icon lucide-strikethrough"><path d="M16 4H9a3 3 0 0 0-2.83 4"/><path d="M14 12a4 4 0 0 1 0 8H6"/><line x1="4" x2="20" y1="12" y2="12"/></svg>`,
  link: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>`,
  code: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>`,
  list: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>`,
  "list-ordered": `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="10" y1="6" x2="21" y2="6"/><line x1="10" y1="12" x2="21" y2="12"/><line x1="10" y1="18" x2="21" y2="18"/><path d="M4 6h1v4h-1"/><path d="M4 10h2"/><path d="M6 18H4c0-1 2-2 2-3s-1-1.5-2-1"/></svg>`,
  attach: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>`,
};

// Map Trix button classes/attributes to Lucide icon names
const TRIX_ICON_MAP = {
  "trix-button--icon-bold": "bold",
  "trix-button--icon-italic": "italic",
  "trix-button--icon-strike": "strikethrough",
  "trix-button--icon-link": "link",
  "trix-button--icon-code": "code",
  "trix-button--icon-bullet": "list",
  "trix-button--icon-number": "list-ordered",
  "trix-button--icon-attach": "attach",
};

export class IconReplacer {
  replaceIconsInToolbar(toolbar, linkHandler) {
    const buttons = toolbar.querySelectorAll(".trix-button");

    buttons.forEach((button) => {
      let iconName = null;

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

      // Intercept link button clicks
      const action = button.getAttribute("data-trix-action");
      const attribute = button.getAttribute("data-trix-attribute");
      if (
        action === "link" ||
        (attribute === "href" &&
          button.classList.contains("trix-button--icon-link"))
      ) {
        linkHandler.setupLinkButton(button, toolbar);
      }
    });
  }
}
