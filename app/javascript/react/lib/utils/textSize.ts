/**
 * Text size: Smaller, Default, Larger or Largest, kept per device in
 * localStorage like Reduce motion. The React layout sets data-text-size on
 * <html> before first paint; useTextSize keeps it right afterwards. CSS
 * (app/assets/tailwind/application.css) scales the root font size by a
 * percentage, so every rem follows, and Default leaves it alone: the
 * browser's or the device's own text size stays the base (14, 16, 18 and
 * 20 px at the usual 16 px).
 */
export type TextSizePreference = "smaller" | "default" | "larger" | "largest";

export const TEXT_SIZE_OPTIONS: {
  value: TextSizePreference;
  label: string;
  description: string;
}[] = [
  { value: "smaller", label: "Smaller", description: "More fits on the screen." },
  {
    value: "default",
    label: "Default",
    description: "The text size your browser or device is set to.",
  },
  { value: "larger", label: "Larger", description: "A little bigger." },
  { value: "largest", label: "Largest", description: "The biggest." },
];

// Read by the layout's inline script too: keep them the same
export const TEXT_SIZE_STORAGE_KEY = "parletto:text-size";

// Fired on window when this tab changes the setting
export const TEXT_SIZE_CHANGE_EVENT = "parletto:text-size-change";

export function isTextSizePreference(
  value: unknown
): value is TextSizePreference {
  return (
    value === "smaller" ||
    value === "default" ||
    value === "larger" ||
    value === "largest"
  );
}

export function readTextSizePreference(): TextSizePreference {
  try {
    const stored = window.localStorage.getItem(TEXT_SIZE_STORAGE_KEY);
    return isTextSizePreference(stored) ? stored : "default";
  } catch {
    return "default";
  }
}

export function writeTextSizePreference(preference: TextSizePreference): void {
  try {
    if (preference === "default") {
      window.localStorage.removeItem(TEXT_SIZE_STORAGE_KEY);
    } else {
      window.localStorage.setItem(TEXT_SIZE_STORAGE_KEY, preference);
    }
  } catch {
    // Storage blocked: the choice still applies until the page reloads
  }
  window.dispatchEvent(new Event(TEXT_SIZE_CHANGE_EVENT));
}

/** Puts data-text-size on <html>, or takes it off for Default */
export function applyTextSize(
  preference: TextSizePreference,
  root: HTMLElement = document.documentElement
): void {
  if (preference === "default") {
    delete root.dataset.textSize;
  } else {
    root.dataset.textSize = preference;
  }
}
