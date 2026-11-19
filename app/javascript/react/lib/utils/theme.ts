/**
 * Light, Dark or Match system. The React layout sets the "dark"
 * class on <html> before first paint; this keeps it right afterwards, when
 * the user changes the setting or the OS switches while on Match system.
 */
export type ThemePreference = "light" | "dark" | "system";

export const THEME_OPTIONS: { value: ThemePreference; label: string }[] = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "Match system" },
];

const DARK_QUERY = "(prefers-color-scheme: dark)";

export function isThemePreference(value: unknown): value is ThemePreference {
  return value === "light" || value === "dark" || value === "system";
}

export function resolveTheme(
  preference: ThemePreference,
  systemPrefersDark: boolean
): "light" | "dark" {
  if (preference === "system") return systemPrefersDark ? "dark" : "light";
  return preference;
}

function darkQuery(): MediaQueryList | null {
  return typeof window.matchMedia === "function"
    ? window.matchMedia(DARK_QUERY)
    : null;
}

/** The color-scheme meta's content for a preference, as the layout writes it */
function colorSchemeFor(preference: ThemePreference): string {
  return preference === "system" ? "light dark" : preference;
}

/**
 * Puts the resolved theme on <html> and, for Match system, follows live
 * prefers-color-scheme changes. Returns a function that stops following.
 */
export function applyTheme(
  preference: ThemePreference,
  root: HTMLElement = document.documentElement
): () => void {
  const query = darkQuery();
  const update = () => {
    const theme = resolveTheme(preference, query?.matches ?? false);
    root.classList.toggle("dark", theme === "dark");
  };

  root.dataset.theme = preference;
  document
    .querySelector('meta[name="color-scheme"]')
    ?.setAttribute("content", colorSchemeFor(preference));
  update();

  if (preference !== "system" || !query) return () => {};
  query.addEventListener("change", update);
  return () => query.removeEventListener("change", update);
}
