/**
 * Light, Dark or Match system. Explicit choices ignore the OS;
 * Match system follows prefers-color-scheme, live.
 */
import {
  applyTheme,
  isThemePreference,
  resolveTheme,
} from "../../../app/javascript/react/lib/utils/theme";

type Listener = () => void;

// A prefers-color-scheme query whose answer the test can flip
function fakeDarkQuery(initiallyDark: boolean) {
  const listeners = new Set<Listener>();
  const query = {
    matches: initiallyDark,
    media: "(prefers-color-scheme: dark)",
    addEventListener: (_: string, listener: Listener) => listeners.add(listener),
    removeEventListener: (_: string, listener: Listener) =>
      listeners.delete(listener),
  };
  window.matchMedia = jest.fn().mockReturnValue(query);
  return {
    listeners,
    setDark(dark: boolean) {
      query.matches = dark;
      listeners.forEach((listener) => listener());
    },
  };
}

describe("resolveTheme", () => {
  it("uses an explicit choice whatever the system says", () => {
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
  });

  it("follows the system for Match system", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
  });
});

describe("isThemePreference", () => {
  it("accepts the three choices only", () => {
    expect(["light", "dark", "system"].every(isThemePreference)).toBe(true);
    expect(isThemePreference("sepia")).toBe(false);
    expect(isThemePreference(undefined)).toBe(false);
  });
});

describe("applyTheme", () => {
  const root = document.documentElement;
  let stop: () => void = () => {};

  afterEach(() => {
    stop();
    root.className = "";
    delete root.dataset.theme;
  });

  it("puts the dark class on <html> for Dark, even on a light system", () => {
    fakeDarkQuery(false);
    stop = applyTheme("dark");
    expect(root.classList.contains("dark")).toBe(true);
    expect(root.dataset.theme).toBe("dark");
  });

  it("removes the dark class for Light, even on a dark system", () => {
    const system = fakeDarkQuery(true);
    root.classList.add("dark");
    stop = applyTheme("light");
    expect(root.classList.contains("dark")).toBe(false);

    // Not listening: the OS switching changes nothing
    expect(system.listeners.size).toBe(0);
    system.setDark(true);
    expect(root.classList.contains("dark")).toBe(false);
  });

  it("follows live prefers-color-scheme changes for Match system", () => {
    const system = fakeDarkQuery(false);
    stop = applyTheme("system");
    expect(root.classList.contains("dark")).toBe(false);

    system.setDark(true);
    expect(root.classList.contains("dark")).toBe(true);

    system.setDark(false);
    expect(root.classList.contains("dark")).toBe(false);
  });

  it("keeps the layout's color-scheme meta in step with the choice", () => {
    fakeDarkQuery(true);
    const meta = document.createElement("meta");
    meta.name = "color-scheme";
    meta.content = "light";
    document.head.appendChild(meta);
    try {
      stop = applyTheme("dark");
      expect(meta.content).toBe("dark");
      stop();
      stop = applyTheme("system");
      expect(meta.content).toBe("light dark");
      stop();
      stop = applyTheme("light");
      expect(meta.content).toBe("light");
    } finally {
      meta.remove();
    }
  });

  it("stops following the system once another choice is applied", () => {
    const system = fakeDarkQuery(false);
    const stopSystem = applyTheme("system");
    expect(system.listeners.size).toBe(1);

    stopSystem();
    stop = applyTheme("light");
    expect(system.listeners.size).toBe(0);
    system.setDark(true);
    expect(root.classList.contains("dark")).toBe(false);
  });
});
