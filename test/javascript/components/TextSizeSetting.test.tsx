/**
 * PCORE-876: Settings → Appearance → Text size. Smaller, Default, Larger or
 * Largest, kept on this device, applied as data-text-size on <html> (the CSS
 * scales the root font size from it), Default with no attribute at all.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { UserSettingsAppearancePage } from "../../../app/javascript/react/components/pages/UserSettingsAppearancePage";
import { TextSize } from "../../../app/javascript/react/components/layout/TextSize";
import {
  TEXT_SIZE_CHANGE_EVENT,
  TEXT_SIZE_STORAGE_KEY,
  applyTextSize,
  isTextSizePreference,
  readTextSizePreference,
  writeTextSizePreference,
} from "../../../app/javascript/react/lib/utils/textSize";

jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1, name: "Alice" }, setUser: jest.fn() }),
}));

jest.mock("../../../app/javascript/react/lib/services/users", () => ({
  usersService: { update: jest.fn(() => Promise.resolve({ user: {} })) },
}));

// Has its own tests, and needs the organization's custom emoji
jest.mock("../../../app/javascript/react/components/forms/QuickReactionsSection", () => ({
  QuickReactionsSection: () => null,
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const html = document.documentElement;

afterEach(() => {
  window.localStorage.clear();
  html.removeAttribute("data-text-size");
});

describe("text size preference", () => {
  it("is Default until something else is saved", () => {
    expect(readTextSizePreference()).toBe("default");
    window.localStorage.setItem(TEXT_SIZE_STORAGE_KEY, "huge");
    expect(readTextSizePreference()).toBe("default");
  });

  it("saves a size, and Default by removing the key", () => {
    const changed = jest.fn();
    window.addEventListener(TEXT_SIZE_CHANGE_EVENT, changed);

    writeTextSizePreference("largest");
    expect(window.localStorage.getItem(TEXT_SIZE_STORAGE_KEY)).toBe("largest");
    expect(readTextSizePreference()).toBe("largest");

    writeTextSizePreference("default");
    expect(window.localStorage.getItem(TEXT_SIZE_STORAGE_KEY)).toBeNull();
    expect(changed).toHaveBeenCalledTimes(2);
    window.removeEventListener(TEXT_SIZE_CHANGE_EVENT, changed);
  });

  it("knows the four sizes", () => {
    expect(["smaller", "default", "larger", "largest"].every(isTextSizePreference)).toBe(true);
    expect(isTextSizePreference("medium")).toBe(false);
  });

  it("puts data-text-size on <html>, and none for Default", () => {
    applyTextSize("smaller");
    expect(html.dataset.textSize).toBe("smaller");
    applyTextSize("default");
    expect(html.hasAttribute("data-text-size")).toBe(false);
  });
});

describe("text size in the app", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = (element: React.ReactElement) =>
    act(() => root.render(<MemoryRouter>{element}</MemoryRouter>));

  const radio = (value: string) =>
    container.querySelector<HTMLInputElement>(`#text_size_${value}`)!;

  it("follows a change from another tab", () => {
    render(<TextSize />);
    expect(html.hasAttribute("data-text-size")).toBe(false);

    window.localStorage.setItem(TEXT_SIZE_STORAGE_KEY, "larger");
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: TEXT_SIZE_STORAGE_KEY }));
    });
    expect(html.dataset.textSize).toBe("larger");
  });

  it("offers the four sizes in Settings, checks the saved one and applies a pick", () => {
    window.localStorage.setItem(TEXT_SIZE_STORAGE_KEY, "larger");
    render(<UserSettingsAppearancePage />);

    const labels = Array.from(
      container.querySelectorAll("input[name='text_size']"),
      (input) => container.querySelector(`label[for='${input.id}']`)!.textContent
    );
    expect(labels).toEqual(["Smaller", "Default", "Larger", "Largest"]);
    expect(radio("larger").checked).toBe(true);
    expect(radio("default").checked).toBe(false);

    act(() => radio("largest").click());
    expect(radio("largest").checked).toBe(true);
    expect(html.dataset.textSize).toBe("largest");
    expect(window.localStorage.getItem(TEXT_SIZE_STORAGE_KEY)).toBe("largest");

    act(() => radio("default").click());
    expect(html.hasAttribute("data-text-size")).toBe(false);
    expect(window.localStorage.getItem(TEXT_SIZE_STORAGE_KEY)).toBeNull();
  });
});
