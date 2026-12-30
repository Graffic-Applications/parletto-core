/**
 * Photos are resized to a 2048 px long edge JPEG before upload (PCORE-896).
 * jsdom has no createImageBitmap and no canvas encoder, so both are stubbed:
 * the bitmap reports the photo's size, and toBlob returns a JPEG whose byte
 * size follows the canvas's pixel count.
 */
import {
  MAX_LONG_EDGE,
  MAX_PHOTO_BYTES,
  downscaleImage,
  fitLongEdge,
  jpegName,
  needsDownscale,
} from "../../../app/javascript/react/lib/utils/downscaleImage";

const MB = 1024 * 1024;

function photo(name: string, type: string, bytes: number): File {
  const file = new File(["x"], name, { type, lastModified: 1234 });
  Object.defineProperty(file, "size", { value: bytes });
  return file;
}

describe("downscaleImage", () => {
  let bitmapSize: { width: number; height: number };
  let decodeError: Error | null;
  let drawn: { width: number; height: number } | null;
  let toBlobArgs: unknown[] | null;
  const close = jest.fn();

  beforeEach(() => {
    bitmapSize = { width: 4000, height: 3000 };
    decodeError = null;
    drawn = null;
    toBlobArgs = null;
    close.mockClear();
    (globalThis as unknown as { createImageBitmap: unknown }).createImageBitmap =
      jest.fn(async () => {
        if (decodeError) throw decodeError;
        return { ...bitmapSize, close };
      });
    jest
      .spyOn(HTMLCanvasElement.prototype, "getContext")
      .mockImplementation(function (this: HTMLCanvasElement) {
        const { width, height } = this;
        return {
          fillRect: jest.fn(),
          drawImage: () => {
            drawn = { width, height };
          },
        } as unknown as CanvasRenderingContext2D;
      });
    jest
      .spyOn(HTMLCanvasElement.prototype, "toBlob")
      .mockImplementation(function (
        this: HTMLCanvasElement,
        callback: BlobCallback,
        ...rest: unknown[]
      ) {
        toBlobArgs = rest;
        // About 0.3 bytes a pixel, as a JPEG photo at 0.85
        const bytes = Math.round(this.width * this.height * 0.3);
        callback(new Blob([new Uint8Array(bytes)], { type: "image/jpeg" }));
      });
  });

  afterEach(() => {
    jest.restoreAllMocks();
    delete (globalThis as unknown as { createImageBitmap?: unknown })
      .createImageBitmap;
  });

  it("resizes a 4000×3000 camera photo to a smaller 2048 px JPEG", async () => {
    const original = photo("IMG_0042.JPG", "image/jpeg", 6 * MB);
    const result = await downscaleImage(original);

    expect(result).not.toBe(original);
    expect(drawn).toEqual({ width: 2048, height: 1536 });
    expect(result.type).toBe("image/jpeg");
    expect(result.name).toBe("IMG_0042.jpg");
    expect(result.size).toBeLessThan(original.size);
    expect(result.lastModified).toBe(1234);
    expect(toBlobArgs).toEqual(["image/jpeg", 0.85]);
    expect(createImageBitmap).toHaveBeenCalledWith(original, {
      imageOrientation: "from-image",
    });
    expect(close).toHaveBeenCalled();
  });

  it("resizes a portrait photo by its height", async () => {
    bitmapSize = { width: 3024, height: 4032 };
    await downscaleImage(photo("p.jpeg", "image/jpeg", 3 * MB));
    expect(drawn).toEqual({ width: 1536, height: 2048 });
  });

  it("re-encodes a photo over 2 MB at its own size when it is small enough in pixels", async () => {
    bitmapSize = { width: 1600, height: 1200 };
    const result = await downscaleImage(photo("big.jpg", "image/jpeg", 3 * MB));
    expect(drawn).toEqual({ width: 1600, height: 1200 });
    expect(result.size).toBeLessThan(3 * MB);
  });

  it("keeps a small JPEG as it is", async () => {
    bitmapSize = { width: 1200, height: 900 };
    const original = photo("small.jpg", "image/jpeg", 300 * 1024);
    expect(await downscaleImage(original)).toBe(original);
    expect(HTMLCanvasElement.prototype.toBlob).not.toHaveBeenCalled();
  });

  it("keeps the original when the JPEG would not be smaller", async () => {
    const original = photo("tight.jpg", "image/jpeg", 900 * 1024);
    expect(await downscaleImage(original)).toBe(original);
  });

  it.each([
    ["a screenshot", "Screenshot.png", "image/png"],
    ["a GIF", "party.gif", "image/gif"],
    ["an SVG", "logo.svg", "image/svg+xml"],
    ["a PDF", "doc.pdf", "application/pdf"],
    ["a video", "clip.mp4", "video/mp4"],
  ])("never touches %s", async (_label, name, type) => {
    const original = photo(name, type, 8 * MB);
    expect(await downscaleImage(original)).toBe(original);
    expect(createImageBitmap).not.toHaveBeenCalled();
  });

  it("resizes WebP and HEIC photos the browser can decode", async () => {
    for (const [name, type] of [
      ["a.webp", "image/webp"],
      ["b.HEIC", "image/heic"],
      ["c.heif", "image/heif"],
    ]) {
      const result = await downscaleImage(photo(name, type, 5 * MB));
      expect(result.type).toBe("image/jpeg");
      expect(result.name).toBe(`${name.split(".")[0]}.jpg`);
    }
  });

  it("uploads the original when it can't be decoded (HEIC outside Safari)", async () => {
    decodeError = new DOMException("The source image could not be decoded.");
    const original = photo("IMG_1.HEIC", "image/heic", 4 * MB);
    expect(await downscaleImage(original)).toBe(original);
  });

  it("uploads the original when the encoder fails", async () => {
    (HTMLCanvasElement.prototype.toBlob as jest.Mock).mockImplementation(
      (callback: BlobCallback) => callback(null)
    );
    const original = photo("x.jpg", "image/jpeg", 6 * MB);
    expect(await downscaleImage(original)).toBe(original);
  });

  it("uploads the original where createImageBitmap doesn't exist", async () => {
    delete (globalThis as unknown as { createImageBitmap?: unknown })
      .createImageBitmap;
    const original = photo("x.jpg", "image/jpeg", 6 * MB);
    expect(await downscaleImage(original)).toBe(original);
  });
});

describe("the sizing rules", () => {
  it("needs a resize past 2048 px or 2 MB", () => {
    expect(needsDownscale(MAX_LONG_EDGE, 1000, MAX_PHOTO_BYTES)).toBe(false);
    expect(needsDownscale(MAX_LONG_EDGE + 1, 1000, 100)).toBe(true);
    expect(needsDownscale(1000, MAX_LONG_EDGE + 1, 100)).toBe(true);
    expect(needsDownscale(100, 100, MAX_PHOTO_BYTES + 1)).toBe(true);
  });

  it("fits the long edge and never enlarges", () => {
    expect(fitLongEdge(4000, 3000)).toEqual({ width: 2048, height: 1536 });
    expect(fitLongEdge(3000, 4000)).toEqual({ width: 1536, height: 2048 });
    expect(fitLongEdge(10000, 3)).toEqual({ width: 2048, height: 1 });
    expect(fitLongEdge(800, 600)).toEqual({ width: 800, height: 600 });
  });

  it("names the result .jpg", () => {
    expect(jpegName("IMG_0042.HEIC")).toBe("IMG_0042.jpg");
    expect(jpegName("my.photo.webp")).toBe("my.photo.jpg");
    expect(jpegName("noext")).toBe("noext.jpg");
    expect(jpegName("")).toBe("photo.jpg");
  });
});
