/**
 * PCORE-136: the thread panel is fixed on the right, so the channel column
 * (header, messages, composer) gets a matching right margin, and the panel
 * narrows so the column keeps room for its header controls.
 */
import React, { act, useRef } from "react";
import { createRoot, Root } from "react-dom/client";
import {
  CHANNEL_COLUMN_ID,
  MIN_CHANNEL_WIDTH,
  fitPanelWidth,
  useThreadPanelResize,
} from "../../../app/javascript/react/lib/hooks/useThreadPanelResize";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Panel({ isMobile = false }: { isMobile?: boolean }) {
  const panelRef = useRef<HTMLDivElement>(null);
  const { panelWidth } = useThreadPanelResize({ panelRef, isMobile });
  return <div ref={panelRef} data-testid="panel" data-width={panelWidth} />;
}

describe("fitPanelWidth", () => {
  it("keeps the desired width when the column still has room", () => {
    expect(fitPanelWidth(480, 320, 1600)).toBe(480);
  });

  it("narrows the panel so the column keeps its minimum width", () => {
    // 1024 - 320 (sidebars) - 240 = 464
    expect(fitPanelWidth(480, 320, 1024)).toBe(1024 - 320 - MIN_CHANNEL_WIDTH);
  });

  it("does not shrink the panel below its floor", () => {
    expect(fitPanelWidth(480, 320, 500)).toBe(200);
  });
});

describe("useThreadPanelResize", () => {
  let container: HTMLDivElement;
  let column: HTMLDivElement;
  let root: Root;

  const setViewport = (width: number) => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
  };

  beforeEach(() => {
    setViewport(1600);
    column = document.createElement("div");
    column.id = CHANNEL_COLUMN_ID;
    column.getBoundingClientRect = () => ({ left: 320 }) as DOMRect;
    document.body.appendChild(column);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    column.remove();
  });

  it("gives the channel column a right margin as wide as the panel and clears it on close", () => {
    act(() => root.render(<Panel />));

    expect(column.style.marginRight).toBe("480px");
    expect(container.querySelector<HTMLElement>("[data-testid=panel]")!.style.width).toBe("480px");

    act(() => root.render(<></>));
    expect(column.style.marginRight).toBe("");
  });

  it("narrows the panel when the window is resized to tablet width", () => {
    act(() => root.render(<Panel />));

    act(() => {
      setViewport(800);
      window.dispatchEvent(new Event("resize"));
    });

    // 800 - 320 - 240 = 240
    expect(column.style.marginRight).toBe("240px");
    expect(container.querySelector<HTMLElement>("[data-testid=panel]")!.dataset.width).toBe("240");
  });

  it("leaves the column alone on mobile, where the panel is full screen", () => {
    setViewport(500);
    act(() => root.render(<Panel isMobile />));

    expect(column.style.marginRight).toBe("");
  });
});
