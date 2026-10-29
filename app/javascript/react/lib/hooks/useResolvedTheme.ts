import { useSyncExternalStore } from "react";

// The theme in effect, read from the "dark" class on <html> (PCORE-232).
// For widgets that take a theme prop instead of following our CSS: toasts
// and the emoji picker.
const subscribe = (onChange: () => void) => {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["class"],
  });
  return () => observer.disconnect();
};

const getSnapshot = (): "light" | "dark" =>
  document.documentElement.classList.contains("dark") ? "dark" : "light";

export function useResolvedTheme(): "light" | "dark" {
  return useSyncExternalStore(subscribe, getSnapshot);
}
