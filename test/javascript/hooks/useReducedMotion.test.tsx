/**
 * Reduce motion: the device's prefers-reduced-motion or the Settings
 * choice (On), whichever asks for less motion. The result is
 * data-reduced-motion on <html>, kept live as either one changes.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { useReducedMotion } from "../../../app/javascript/react/lib/hooks/useReducedMotion";
import {
  REDUCED_MOTION_STORAGE_KEY,
  isReducedMotionPreference,
  readReducedMotionPreference,
  resolveReducedMotion,
  scrollBehavior,
} from "../../../app/javascript/react/lib/utils/reducedMotion";

(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

type Listener = () => void;

const roots: Root[] = [];

// Renders the hook in a probe; result.current is its latest return value
function renderHook<T>(hook: () => T): { result: { current: T } } {
  const result = {} as { current: T };
  const Probe = () => {
    result.current = hook();
    return null;
  };
  const root = createRoot(document.createElement("div"));
  roots.push(root);
  act(() => root.render(<Probe />));
  return { result };
}

// A prefers-reduced-motion query whose answer the test can flip
function fakeReducedMotionQuery(initiallyReduced: boolean) {
  const listeners = new Set<Listener>();
  const query = {
    matches: initiallyReduced,
    media: "(prefers-reduced-motion: reduce)",
    addEventListener: (_: string, listener: Listener) => listeners.add(listener),
    removeEventListener: (_: string, listener: Listener) =>
      listeners.delete(listener),
  };
  window.matchMedia = jest.fn().mockReturnValue(query);
  return {
    setReduced(reduced: boolean) {
      query.matches = reduced;
      listeners.forEach((listener) => listener());
    },
  };
}

const root = document.documentElement;
const originalMatchMedia = window.matchMedia;

afterEach(() => {
  act(() => roots.splice(0).forEach((root) => root.unmount()));
  window.localStorage.clear();
  delete root.dataset.reducedMotion;
  window.matchMedia = originalMatchMedia;
});

describe("resolveReducedMotion", () => {
  it("reduces when either the setting or the device asks", () => {
    expect(resolveReducedMotion("auto", false)).toBe(false);
    expect(resolveReducedMotion("auto", true)).toBe(true);
    expect(resolveReducedMotion("on", false)).toBe(true);
    expect(resolveReducedMotion("on", true)).toBe(true);
  });
});

describe("readReducedMotionPreference", () => {
  it("is Match device unless On is stored", () => {
    expect(readReducedMotionPreference()).toBe("auto");
    window.localStorage.setItem(REDUCED_MOTION_STORAGE_KEY, "sideways");
    expect(readReducedMotionPreference()).toBe("auto");
    window.localStorage.setItem(REDUCED_MOTION_STORAGE_KEY, "on");
    expect(readReducedMotionPreference()).toBe("on");
  });

  it("knows the two choices only", () => {
    expect(["auto", "on"].every(isReducedMotionPreference)).toBe(true);
    expect(isReducedMotionPreference("off")).toBe(false);
  });
});

describe("useReducedMotion", () => {
  it("leaves motion on when neither the device nor the setting asks", () => {
    fakeReducedMotionQuery(false);
    const { result } = renderHook(() => useReducedMotion());

    expect(result.current.preference).toBe("auto");
    expect(result.current.reduced).toBe(false);
    expect(root.hasAttribute("data-reduced-motion")).toBe(false);
    expect(scrollBehavior()).toBe("smooth");
  });

  it("follows the device on Match device, live", () => {
    const device = fakeReducedMotionQuery(true);
    const { result } = renderHook(() => useReducedMotion());

    expect(result.current.reduced).toBe(true);
    expect(root.hasAttribute("data-reduced-motion")).toBe(true);
    expect(scrollBehavior()).toBe("auto");

    act(() => device.setReduced(false));
    expect(result.current.reduced).toBe(false);
    expect(root.hasAttribute("data-reduced-motion")).toBe(false);
  });

  it("reduces on On whatever the device says, and stores the choice", () => {
    const device = fakeReducedMotionQuery(false);
    const { result } = renderHook(() => useReducedMotion());

    act(() => result.current.setPreference("on"));
    expect(result.current.preference).toBe("on");
    expect(result.current.reduced).toBe(true);
    expect(root.hasAttribute("data-reduced-motion")).toBe(true);
    expect(window.localStorage.getItem(REDUCED_MOTION_STORAGE_KEY)).toBe("on");

    // The device turning reduce motion on and off again changes nothing
    act(() => device.setReduced(true));
    act(() => device.setReduced(false));
    expect(result.current.reduced).toBe(true);

    // Back to Match device: the device decides again
    act(() => result.current.setPreference("auto"));
    expect(result.current.reduced).toBe(false);
    expect(root.hasAttribute("data-reduced-motion")).toBe(false);
    expect(window.localStorage.getItem(REDUCED_MOTION_STORAGE_KEY)).toBeNull();
  });

  it("picks up a change made in another tab", () => {
    fakeReducedMotionQuery(false);
    const { result } = renderHook(() => useReducedMotion());

    act(() => {
      window.localStorage.setItem(REDUCED_MOTION_STORAGE_KEY, "on");
      window.dispatchEvent(
        new StorageEvent("storage", { key: REDUCED_MOTION_STORAGE_KEY })
      );
    });
    expect(result.current.reduced).toBe(true);
  });

  it("keeps every user of the hook in step", () => {
    fakeReducedMotionQuery(false);
    const settings = renderHook(() => useReducedMotion());
    const app = renderHook(() => useReducedMotion());

    act(() => settings.result.current.setPreference("on"));
    expect(app.result.current.reduced).toBe(true);
  });
});
