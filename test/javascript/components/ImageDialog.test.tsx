/**
 * Tests for ImageDialog dismissal (GitHub issue #23: tapping beside the
 * image did not close the dialog, only tapping above or below it did).
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { ImageDialog } from "../../../app/javascript/react/components/dialogs/ImageDialog";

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
      root.render(<ImageDialog imageUrl="/photo.jpg" onClose={onClose} />);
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
          imageUrl="https://assets.example.com/organizations/1/files/a.png"
          downloadUrl="/uploads/organizations/1/files/a.png"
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
});
