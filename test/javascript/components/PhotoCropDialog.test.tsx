/**
 * The profile photo crop dialog: keys move and zoom the frame, Save hands
 * back the cropped square, Cancel and Escape hand back nothing.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { PhotoCropDialog } from "../../../app/javascript/react/components/forms/PhotoCropDialog";
import { renderCrop } from "../../../app/javascript/react/lib/utils/photoCrop";

jest.mock("../../../app/javascript/react/lib/utils/photoCrop", () => ({
  ...jest.requireActual("../../../app/javascript/react/lib/utils/photoCrop"),
  renderCrop: jest.fn(),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("PhotoCropDialog", () => {
  let container: HTMLDivElement;
  let root: Root;
  const onSave = jest.fn();
  const onCancel = jest.fn();
  const file = new File(["jpg"], "ana.jpg", { type: "image/jpeg" });
  const cropped = new File(["square"], "ana.jpg", { type: "image/jpeg" });

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    onSave.mockReset();
    onCancel.mockReset();
    (renderCrop as jest.Mock).mockReset().mockResolvedValue(cropped);
    // jsdom has no canvas
    HTMLCanvasElement.prototype.getContext = jest.fn(() => ({
      drawImage: jest.fn(),
    })) as unknown as typeof HTMLCanvasElement.prototype.getContext;
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const frame = () => document.querySelector<HTMLElement>("[data-testid=photo-crop-frame]")!;
  const photo = () => frame().querySelector("canvas")!;
  const button = (name: string) =>
    [...document.querySelectorAll("button")].find((b) => b.textContent === name)!;
  const press = async (key: string, target: Element = frame()) => {
    await act(async () => {
      target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    });
  };

  // jsdom decodes no images: the photo is a bitmap of the given size
  let bitmap: { width: number; height: number; close: jest.Mock };
  const open = async (width = 1200, height = 800) => {
    bitmap = { width, height, close: jest.fn() };
    (globalThis as unknown as { createImageBitmap: jest.Mock }).createImageBitmap = jest.fn(
      async () => bitmap,
    );
    await act(async () => {
      root.render(<PhotoCropDialog file={file} onSave={onSave} onCancel={onCancel} />);
    });
  };

  it("opens framed on the centre, with the frame focused", async () => {
    await open();
    expect(document.activeElement).toBe(frame());
    expect(photo().style.left).toBe("-25%");
    expect(photo().style.width).toBe("150%");
  });

  it("opens a square photo already framed", async () => {
    await open(512, 512);
    expect(photo().style.left).toBe("0%");
    expect(photo().style.width).toBe("100%");
  });

  it("moves the frame with the arrows and zooms with + and -", async () => {
    await open();
    await press("ArrowRight");
    // The frame moved right by 5% of its side, so the photo moved left
    expect(parseFloat(photo().style.left)).toBeCloseTo(-30);

    await press("+");
    expect(parseFloat(photo().style.width)).toBeCloseTo(165);
    await press("-");
    expect(parseFloat(photo().style.width)).toBeCloseTo(150);
  });

  it("saves the crop on Enter", async () => {
    await open();
    await press("Enter");
    expect(renderCrop).toHaveBeenCalledWith(bitmap, { cx: 600, cy: 400, zoom: 1 }, file);
    expect(onSave).toHaveBeenCalledWith(cropped);
    expect(onCancel).not.toHaveBeenCalled();
  });

  it("Cancel hands back nothing", async () => {
    await open();
    await act(async () => {
      button("Cancel").click();
    });
    expect(onCancel).toHaveBeenCalled();
    expect(renderCrop).not.toHaveBeenCalled();
    expect(onSave).not.toHaveBeenCalled();
  });

  it("Enter on Cancel cancels rather than saves", async () => {
    await open();
    await press("Enter", button("Cancel"));
    expect(renderCrop).not.toHaveBeenCalled();
  });

  it("draws the photo on a canvas, never from a URL", async () => {
    await open();
    expect(createImageBitmap).toHaveBeenCalledWith(file, { imageOrientation: "from-image" });
    expect(document.querySelector("[role=dialog] img")).toBeNull();
    expect(document.querySelectorAll("[role=dialog] canvas")).toHaveLength(2);
  });

  it("Escape cancels", async () => {
    await open();
    await press("Escape");
    expect(onCancel).toHaveBeenCalled();
    expect(onSave).not.toHaveBeenCalled();
  });
});
