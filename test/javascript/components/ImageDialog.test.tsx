/**
 * Tests for ImageDialog dismissal (GitHub issue #23: tapping beside the
 * image did not close the dialog, only tapping above or below it did), and
 * the viewer over a message's images (PCORE-721).
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import {
  ImageDialog,
  SWIPE_THRESHOLD,
} from "../../../app/javascript/react/components/dialogs/ImageDialog";
import { handleShellBack } from "../../../app/javascript/react/lib/utils/shellBack";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("ImageDialog", () => {
  let container: HTMLDivElement;
  let root: Root;
  let onClose: jest.Mock;

  const click = (el: Element) => {
    act(() => {
      el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
  };

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    onClose = jest.fn();
    act(() => {
      root.render(
        <ImageDialog images={[{ url: "/photo.jpg" }]} onClose={onClose} />,
      );
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const content = () => document.querySelector('[role="dialog"]') as HTMLElement;

  it("closes when clicking the area beside the image", () => {
    const backdrop = content().querySelector("[data-image-dialog-backdrop]");
    expect(backdrop).not.toBeNull();

    click(backdrop!);

    expect(onClose).toHaveBeenCalled();
  });

  it("closes when clicking the dialog content outside the backdrop", () => {
    click(content());

    expect(onClose).toHaveBeenCalled();
  });

  it("does not close when clicking the image", () => {
    click(content().querySelector("img")!);

    expect(onClose).not.toHaveBeenCalled();
  });

  it("does not close when clicking the download link", () => {
    click(content().querySelector('a[aria-label="Download image"]')!);

    expect(onClose).not.toHaveBeenCalled();
  });

  it("downloads the image itself when there is no attachment link", () => {
    const link = content().querySelector('a[aria-label="Download image"]')!;

    expect(link.getAttribute("href")).toBe("/photo.jpg");
  });

  // PCORE-608: the image is on the assets CDN, which a Custom Tab can't read
  it("downloads through the attachment link when there is one", () => {
    act(() => {
      root.render(
        <ImageDialog
          images={[
            {
              url: "https://assets.example.com/organizations/1/files/a.png",
              downloadUrl: "/uploads/organizations/1/files/a.png",
            },
          ]}
          onClose={onClose}
        />,
      );
    });

    const link = content().querySelector('a[aria-label="Download image"]')!;
    expect(link.getAttribute("href")).toBe("/uploads/organizations/1/files/a.png");
    expect(content().querySelector("img")!.getAttribute("src")).toBe(
      "https://assets.example.com/organizations/1/files/a.png",
    );
  });

  it("fills the viewport instead of the default centered max-w-lg box", () => {
    const classes = content().className.split(/\s+/);

    expect(classes).toContain("inset-0");
    expect(classes).toContain("max-w-none");
    expect(classes).not.toContain("max-w-lg");
  });

  it("shows no counter or chevrons for a single image", () => {
    expect(content().querySelector("[data-image-viewer-counter]")).toBeNull();
    expect(content().querySelector('[aria-label="Next image"]')).toBeNull();
  });
});

describe("ImageDialog with several images", () => {
  let container: HTMLDivElement;
  let root: Root;
  let onClose: jest.Mock;

  const images = [
    { url: "/a.png", downloadUrl: "/uploads/a.png" },
    { url: "/b.png", downloadUrl: "/uploads/b.png" },
    { url: "/c.png" },
  ];

  const render = (startIndex: number) => {
    act(() => {
      root.render(
        <ImageDialog images={images} startIndex={startIndex} onClose={onClose} />,
      );
    });
  };

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    onClose = jest.fn();
    render(1);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const content = () => document.querySelector('[role="dialog"]') as HTMLElement;
  const counter = () =>
    content().querySelector("[data-image-viewer-counter]")!.textContent;
  const src = () => content().querySelector("img")!.getAttribute("src");
  const stage = () =>
    content().querySelector("[data-image-dialog-backdrop]") as HTMLElement;
  const card = () =>
    content().querySelector("[data-image-viewer-card]") as HTMLElement;
  const button = (label: string) =>
    content().querySelector(`[aria-label="${label}"]`) as HTMLButtonElement;

  const key = (k: string) => {
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));
    });
  };

  // jsdom has no PointerEvent; React reads these fields off a MouseEvent
  const pointer = (
    el: Element,
    type: string,
    x: number,
    y = 100,
    id = 1,
    pointerType = "touch",
  ) => {
    const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y });
    Object.defineProperty(event, "pointerId", { value: id });
    Object.defineProperty(event, "pointerType", { value: pointerType });
    act(() => {
      el.dispatchEvent(event);
    });
  };

  const swipe = (dx: number) => {
    pointer(stage(), "pointerdown", 200);
    pointer(stage(), "pointermove", 200 + dx / 2);
    pointer(stage(), "pointermove", 200 + dx);
    pointer(stage(), "pointerup", 200 + dx);
  };

  it("opens at the tapped image with an n of m counter", () => {
    expect(counter()).toBe("2 of 3");
    expect(src()).toBe("/b.png");
  });

  it("moves with the arrow keys and stops at either end", () => {
    key("ArrowRight");
    expect(counter()).toBe("3 of 3");
    expect(src()).toBe("/c.png");

    key("ArrowRight");
    expect(counter()).toBe("3 of 3");

    key("ArrowLeft");
    key("ArrowLeft");
    key("ArrowLeft");
    expect(counter()).toBe("1 of 3");
    expect(src()).toBe("/a.png");
  });

  it("moves with the chevrons, hiding (not removing) the one at an end", () => {
    act(() => button("Next image").click());
    expect(counter()).toBe("3 of 3");
    expect(button("Next image").disabled).toBe(true);
    expect(button("Next image").className).toContain("disabled:invisible");

    act(() => button("Previous image").click());
    act(() => button("Previous image").click());
    expect(counter()).toBe("1 of 3");
    expect(button("Previous image").disabled).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("downloads the image on screen", () => {
    const link = () => button("Download image").getAttribute("href");
    expect(link()).toBe("/uploads/b.png");

    key("ArrowRight");
    expect(link()).toBe("/c.png");
  });

  it("swipes left to the next image and right to the previous one", () => {
    swipe(-(SWIPE_THRESHOLD + 20));
    expect(counter()).toBe("3 of 3");

    swipe(SWIPE_THRESHOLD + 20);
    swipe(SWIPE_THRESHOLD + 20);
    expect(counter()).toBe("1 of 3");
  });

  it("follows the finger and snaps back after a short swipe", () => {
    pointer(stage(), "pointerdown", 200);
    pointer(stage(), "pointermove", 170);
    expect(card().style.transform).toContain("translate3d(-30px, 0px, 0)");

    pointer(stage(), "pointerup", 170);
    expect(counter()).toBe("2 of 3");
    expect(card().style.transform).toContain("translate3d(0px, 0px, 0)");
  });

  it("animates the snap back only without reduced motion", () => {
    pointer(stage(), "pointerdown", 200);
    pointer(stage(), "pointermove", 170);
    expect(card().className).not.toContain("transition-transform");

    pointer(stage(), "pointerup", 170);
    const classes = card().className.split(/\s+/);
    expect(classes).toContain("motion-safe:transition-transform");
    expect(classes).not.toContain("transition-transform");
  });

  it("does not close when a swipe ends on the backdrop", () => {
    pointer(stage(), "pointerdown", 200);
    pointer(stage(), "pointermove", 100);
    pointer(stage(), "pointerup", 100);
    click(stage());

    expect(onClose).not.toHaveBeenCalled();

    click(stage());
    expect(onClose).toHaveBeenCalled();
  });

  it("zooms in on a double tap and back out on another", () => {
    const tap = () => {
      pointer(card(), "pointerdown", 200);
      pointer(card(), "pointerup", 200);
    };
    tap();
    tap();
    expect(Number(card().dataset.scale)).toBeGreaterThan(1);

    // Zoomed, a one-finger drag pans instead of moving to another image
    pointer(stage(), "pointerdown", 200);
    pointer(stage(), "pointermove", 100);
    pointer(stage(), "pointerup", 100);
    expect(counter()).toBe("2 of 3");

    tap();
    tap();
    expect(card().dataset.scale).toBe("1");
  });

  it("zooms on a mouse double-click", () => {
    pointer(card(), "pointerdown", 200, 100, 1, "mouse");
    pointer(card(), "pointerup", 200, 100, 1, "mouse");
    act(() => {
      card().dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    });
    expect(Number(card().dataset.scale)).toBeGreaterThan(1);
  });

  it("pinches to zoom", () => {
    pointer(stage(), "pointerdown", 150, 100, 1);
    pointer(stage(), "pointerdown", 250, 100, 2);
    pointer(stage(), "pointermove", 100, 100, 1);
    pointer(stage(), "pointermove", 300, 100, 2);

    expect(card().dataset.scale).toBe("2");

    pointer(stage(), "pointerup", 100, 100, 1);
    pointer(stage(), "pointerup", 300, 100, 2);
    expect(card().dataset.scale).toBe("2");
    expect(counter()).toBe("2 of 3");
  });

  it("goes back to an unzoomed view on the next image", () => {
    pointer(stage(), "pointerdown", 150, 100, 1);
    pointer(stage(), "pointerdown", 250, 100, 2);
    pointer(stage(), "pointermove", 100, 100, 1);
    pointer(stage(), "pointerup", 100, 100, 1);
    pointer(stage(), "pointerup", 250, 100, 2);
    key("ArrowRight");

    expect(card().dataset.scale).toBe("1");
  });

  it("starts over at the tapped image when another is tapped", () => {
    key("ArrowRight");
    render(0);
    expect(counter()).toBe("1 of 3");
  });

  // The app's back button (Android) closes the viewer
  it("closes on the app's back button", () => {
    let handled = false;
    act(() => {
      handled = handleShellBack();
    });

    expect(handled).toBe(true);
    expect(onClose).toHaveBeenCalled();
  });

  function click(el: Element) {
    act(() => {
      el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
  }
});

// PCORE-762: on a phone, Share (the system sheet: Save to Photos, send it
// on) in place of Download where the browser can share the file
describe("ImageDialog Share on a phone", () => {
  let container: HTMLDivElement;
  let root: Root;
  let onClose: jest.Mock;
  let phone: boolean;
  let share: jest.Mock;
  let canShare: jest.Mock;
  let fetchMock: jest.Mock;
  const originalMatchMedia = window.matchMedia;

  const images = [
    {
      url: "https://assets.example.com/organizations/1/files/abc",
      downloadUrl: "/uploads/organizations/1/files/abc",
      filename: "beach.png",
    },
    { url: "/uploads/organizations/1/files/def" },
  ];

  const content = () => document.querySelector('[role="dialog"]') as HTMLElement;
  const shareButton = () =>
    content().querySelector('button[aria-label="Share image"]') as HTMLButtonElement | null;
  const downloadLink = () =>
    content().querySelector('a[aria-label="Download image"]') as HTMLAnchorElement | null;

  // fetch, then the blob, then the state update
  const settle = async () => {
    for (let i = 0; i < 5; i++) {
      await act(async () => {
        await Promise.resolve();
      });
    }
  };

  const open = async () => {
    act(() => {
      root.render(<ImageDialog images={images} onClose={onClose} />);
    });
    await settle();
  };

  const tap = async (el: Element) => {
    await act(async () => {
      el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    await settle();
  };

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    onClose = jest.fn();
    phone = true;
    window.matchMedia = jest.fn().mockImplementation((query: string) => ({
      matches: phone && query === "(max-width: 639px)",
      media: query,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
    })) as unknown as typeof window.matchMedia;
    share = jest.fn().mockResolvedValue(undefined);
    canShare = jest.fn().mockReturnValue(true);
    Object.defineProperty(navigator, "share", { value: share, configurable: true });
    Object.defineProperty(navigator, "canShare", { value: canShare, configurable: true });
    fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      blob: () => Promise.resolve(new Blob(["png"], { type: "image/png" })),
    });
    global.fetch = fetchMock;
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    window.matchMedia = originalMatchMedia;
    delete (navigator as unknown as Record<string, unknown>).share;
    delete (navigator as unknown as Record<string, unknown>).canShare;
    delete (global as unknown as Record<string, unknown>).fetch;
  });

  it("shares the image as a file in place of Download", async () => {
    await open();

    expect(fetchMock).toHaveBeenCalledWith(images[0].url, { credentials: "include" });
    expect(downloadLink()).toBeNull();
    await tap(shareButton()!);

    expect(share).toHaveBeenCalledTimes(1);
    const [file] = share.mock.calls[0][0].files as File[];
    expect(file).toBeInstanceOf(File);
    expect(file.name).toBe("beach.png");
    expect(file.type).toBe("image/png");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("names the file after the URL when there is no file name", async () => {
    act(() => {
      root.render(<ImageDialog images={images} startIndex={1} onClose={onClose} />);
    });
    await settle();
    await tap(shareButton()!);

    expect(share.mock.calls[0][0].files[0].name).toBe("def");
  });

  it("fetches the next image's file after a swipe or arrow", async () => {
    await open();
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight" }));
    });
    await settle();

    expect(fetchMock).toHaveBeenLastCalledWith(images[1].url, { credentials: "include" });
    await tap(shareButton()!);
    expect(share.mock.calls[0][0].files[0].name).toBe("def");
  });

  it("keeps Download where files can't be shared", async () => {
    canShare.mockReturnValue(false);
    await open();

    expect(shareButton()).toBeNull();
    expect(downloadLink()!.getAttribute("href")).toBe(images[0].downloadUrl);
  });

  it("keeps Download without Web Share (Android's WebView)", async () => {
    delete (navigator as unknown as Record<string, unknown>).share;
    await open();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(shareButton()).toBeNull();
    expect(downloadLink()).not.toBeNull();
  });

  it("keeps Download when the image can't be fetched", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    await open();

    expect(shareButton()).toBeNull();
    expect(downloadLink()).not.toBeNull();
  });

  it("stays on Share when the sheet is dismissed", async () => {
    share.mockRejectedValue(new DOMException("cancelled", "AbortError"));
    await open();
    await tap(shareButton()!);

    expect(shareButton()).not.toBeNull();
  });

  it("downloads instead when sharing fails", async () => {
    share.mockRejectedValue(new DOMException("no gesture", "NotAllowedError"));
    const clicked = jest
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});
    await open();
    await tap(shareButton()!);

    expect(shareButton()).toBeNull();
    expect(clicked).toHaveBeenCalled();
    expect(clicked.mock.contexts[0]).toBe(downloadLink());
    clicked.mockRestore();
  });

  // Solid black below sm (the phone layout); the overlay shows through above
  it("is full-bleed black on a phone, as before on a desktop", async () => {
    await open();
    const classes = content().className.split(/\s+/);

    expect(classes).toContain("bg-black");
    expect(classes).toContain("sm:bg-transparent");
    expect(classes).not.toContain("bg-transparent");
  });

  it("keeps Download, not Share, on a desktop", async () => {
    phone = false;
    await open();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(shareButton()).toBeNull();
    expect(downloadLink()).not.toBeNull();
  });
});
