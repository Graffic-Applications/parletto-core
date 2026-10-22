/**
 * PCORE-14 (GH #6): unread messages show as "(N) " in the tab title and a red
 * dot on the favicon. Both clear when everything is read.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import {
  titleWithCount,
  useUnreadIndicator,
} from "../../../app/javascript/react/lib/hooks/useUnreadIndicator";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const DOTTED = "data:image/png;base64,dotted";

function Indicator({ count }: { count: number }) {
  useUnreadIndicator(count);
  return null;
}

describe("titleWithCount", () => {
  it("prefixes the count and replaces an existing prefix", () => {
    expect(titleWithCount("Parletto", 3)).toBe("(3) Parletto");
    expect(titleWithCount("(3) Parletto", 1)).toBe("(1) Parletto");
    expect(titleWithCount("(3) Parletto", 0)).toBe("Parletto");
  });
});

describe("useUnreadIndicator", () => {
  let container: HTMLDivElement;
  let root: Root;
  const OriginalImage = global.Image;

  beforeEach(() => {
    document.head.innerHTML = `
      <title>Parletto</title>
      <link rel="icon" href="/favicon.ico" type="image/x-icon">
      <link rel="icon" href="/favicon-32x32.png" type="image/png" sizes="32x32">
    `;

    // jsdom does not load images or implement canvas, so stub both.
    class FakeImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_value: string) {
        setTimeout(() => this.onload?.(), 0);
      }
    }
    (global as unknown as { Image: unknown }).Image = FakeImage;
    jest
      .spyOn(HTMLCanvasElement.prototype, "getContext")
      .mockReturnValue({
        drawImage: jest.fn(),
        beginPath: jest.fn(),
        arc: jest.fn(),
        fill: jest.fn(),
        stroke: jest.fn(),
      } as unknown as CanvasRenderingContext2D);
    jest.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue(DOTTED);

    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    global.Image = OriginalImage;
    jest.restoreAllMocks();
  });

  const hrefs = () =>
    Array.from(document.querySelectorAll('link[rel="icon"]')).map((link) =>
      link.getAttribute("href")
    );

  async function render(count: number) {
    act(() => root.render(<Indicator count={count} />));
    // Let the stubbed favicon image "load".
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
  }

  it("leaves the title and favicon alone with nothing unread", async () => {
    await render(0);
    expect(document.title).toBe("Parletto");
    expect(hrefs()).toEqual(["/favicon.ico", "/favicon-32x32.png"]);
  });

  it("shows the count and dot, then clears them on read", async () => {
    await render(1);
    expect(document.title).toBe("(1) Parletto");
    expect(hrefs()).toEqual([DOTTED, DOTTED]);

    await render(4);
    expect(document.title).toBe("(4) Parletto");

    await render(0);
    expect(document.title).toBe("Parletto");
    expect(hrefs()).toEqual(["/favicon.ico", "/favicon-32x32.png"]);
  });

  it("restores the title and favicon on unmount", async () => {
    await render(2);
    act(() => root.unmount());
    root = createRoot(container);
    expect(document.title).toBe("Parletto");
    expect(hrefs()).toEqual(["/favicon.ico", "/favicon-32x32.png"]);
  });
});
