/**
 * Toasts show at the top on a phone, where at the bottom they covered the
 * composer, and bottom right on wider screens.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { AppToaster } from "../../../app/javascript/react/components/layout/AppToaster";

const mockToaster = jest.fn((_props: { position: string }) => null);
jest.mock("sonner", () => ({
  Toaster: (props: { position: string }) => mockToaster(props),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("AppToaster", () => {
  let container: HTMLDivElement;
  let root: Root;
  let phone: boolean;
  let listeners: Array<() => void>;
  const originalMatchMedia = window.matchMedia;

  beforeEach(() => {
    mockToaster.mockClear();
    phone = false;
    listeners = [];
    window.matchMedia = jest.fn((query: string) => ({
      matches: query === "(max-width: 639px)" && phone,
      media: query,
      addEventListener: (_: string, listener: () => void) => listeners.push(listener),
      removeEventListener: jest.fn(),
    })) as unknown as typeof window.matchMedia;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    window.matchMedia = originalMatchMedia;
  });

  const position = () => mockToaster.mock.calls.at(-1)![0].position;

  it("is bottom right on wider screens", () => {
    act(() => root.render(<AppToaster />));
    expect(position()).toBe("bottom-right");
  });

  it("is at the top on a phone", () => {
    phone = true;
    act(() => root.render(<AppToaster />));
    expect(position()).toBe("top-center");
  });

  it("moves when the viewport narrows", () => {
    act(() => root.render(<AppToaster />));
    phone = true;
    act(() => listeners.forEach((listener) => listener()));
    expect(position()).toBe("top-center");
  });
});
