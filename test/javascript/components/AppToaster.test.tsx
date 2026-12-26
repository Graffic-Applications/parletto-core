/**
 * Toasts show at the top on a phone, where at the bottom they covered the
 * composer, and bottom right on wider screens. On a phone they start below
 * the safe area: under the status bar or notch their buttons couldn't be
 * tapped (PCORE-776).
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { AppToaster } from "../../../app/javascript/react/components/layout/AppToaster";

type ToasterProps = { position: string; offset?: unknown; mobileOffset?: unknown };
const mockToaster = jest.fn((_props: ToasterProps) => null);
jest.mock("sonner", () => ({
  Toaster: (props: ToasterProps) => mockToaster(props),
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

  const props = () => mockToaster.mock.calls.at(-1)![0];
  const position = () => props().position;
  const safeTop = { top: "calc(env(safe-area-inset-top, 0px) + 16px)" };

  it("is bottom right on wider screens", () => {
    act(() => root.render(<AppToaster />));
    expect(position()).toBe("bottom-right");
    expect(props().offset).toBeUndefined();
    expect(props().mobileOffset).toBeUndefined();
  });

  it("is at the top on a phone", () => {
    phone = true;
    act(() => root.render(<AppToaster />));
    expect(position()).toBe("top-center");
  });

  it("starts below the status bar and notch on a phone", () => {
    phone = true;
    act(() => root.render(<AppToaster />));
    // sonner reads mobileOffset under 600px wide and offset above it
    expect(props().offset).toEqual(safeTop);
    expect(props().mobileOffset).toEqual(safeTop);
  });

  it("hands the safe-area offset to sonner's CSS", async () => {
    const { Toaster, toast } = jest.requireActual("sonner");
    mockToaster.mockImplementation((p: ToasterProps) => <Toaster {...p} />);
    phone = true;
    act(() => root.render(<AppToaster />));
    // sonner adds the toast on a timeout
    await act(async () => {
      toast("Parletto was updated");
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const toaster = container.querySelector<HTMLElement>("[data-sonner-toaster]")!;
    mockToaster.mockImplementation(() => null);
    expect(toaster.dataset.yPosition).toBe("top");
    expect(toaster.style.getPropertyValue("--mobile-offset-top")).toBe(safeTop.top);
    expect(toaster.style.getPropertyValue("--offset-top")).toBe(safeTop.top);
  });

  it("moves when the viewport narrows", () => {
    act(() => root.render(<AppToaster />));
    phone = true;
    act(() => listeners.forEach((listener) => listener()));
    expect(position()).toBe("top-center");
  });
});
