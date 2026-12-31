import {
  clampCrop,
  cropSourceRect,
  imagePlacement,
  initialCrop,
  outputName,
  outputSize,
  outputType,
  panCrop,
  zoomCrop,
} from "../../../app/javascript/react/lib/utils/photoCrop";

describe("photoCrop", () => {
  it("frames the whole shorter side, centred, at first", () => {
    expect(cropSourceRect(initialCrop(1200, 800), 1200, 800)).toEqual({
      sx: 200,
      sy: 0,
      size: 800,
    });
    expect(cropSourceRect(initialCrop(600, 900), 600, 900)).toEqual({
      sx: 0,
      sy: 150,
      size: 600,
    });
  });

  it("frames a square photo whole", () => {
    expect(cropSourceRect(initialCrop(512, 512), 512, 512)).toEqual({ sx: 0, sy: 0, size: 512 });
  });

  it("zooms about the centre", () => {
    const crop = zoomCrop(initialCrop(1200, 800), 2, 1200, 800);
    expect(cropSourceRect(crop, 1200, 800)).toEqual({ sx: 400, sy: 200, size: 400 });
  });

  it("keeps the zoom between 1 and 4", () => {
    expect(zoomCrop(initialCrop(100, 100), 0.5, 100, 100).zoom).toBe(1);
    expect(zoomCrop(initialCrop(100, 100), 9, 100, 100).zoom).toBe(4);
  });

  it("moves the frame against the drag, in image pixels", () => {
    // 800 image px across a 400 px frame: 2 image px per screen px
    const crop = panCrop(initialCrop(1200, 800), 50, 0, 400, 1200, 800);
    expect(cropSourceRect(crop, 1200, 800)).toEqual({ sx: 100, sy: 0, size: 800 });
  });

  it("scales the drag by the zoom", () => {
    const zoomed = zoomCrop(initialCrop(1200, 800), 2, 1200, 800);
    const crop = panCrop(zoomed, 0, -100, 400, 1200, 800);
    expect(cropSourceRect(crop, 1200, 800)).toEqual({ sx: 400, sy: 300, size: 400 });
  });

  it("keeps the frame inside the photo", () => {
    const crop = panCrop(initialCrop(1200, 800), -10000, 10000, 400, 1200, 800);
    expect(cropSourceRect(crop, 1200, 800)).toEqual({ sx: 400, sy: 0, size: 800 });
    expect(clampCrop({ cx: -5, cy: 5000, zoom: 2 }, 1200, 800)).toEqual({
      cx: 200,
      cy: 600,
      zoom: 2,
    });
  });

  it("keeps the frame inside after zooming out at an edge", () => {
    const atEdge = panCrop(zoomCrop(initialCrop(1200, 800), 4, 1200, 800), -10000, 0, 400, 1200, 800);
    expect(cropSourceRect(zoomCrop(atEdge, 1, 1200, 800), 1200, 800)).toEqual({
      sx: 400,
      sy: 0,
      size: 800,
    });
  });

  it("places the photo in the frame as percentages", () => {
    expect(imagePlacement(initialCrop(1200, 800), 1200, 800)).toEqual({
      left: "-25%",
      top: "0%",
      width: "150%",
      height: "100%",
    });
  });

  it("outputs at most 512 square, never upscaled", () => {
    expect(outputSize(3000)).toBe(512);
    expect(outputSize(300.4)).toBe(300);
  });

  it("keeps JPEG as JPEG and makes the rest PNG", () => {
    expect(outputType("image/jpeg")).toBe("image/jpeg");
    expect(outputType("image/png")).toBe("image/png");
    expect(outputType("image/webp")).toBe("image/png");
    expect(outputName("me.jpeg", "image/jpeg")).toBe("me.jpg");
    expect(outputName("me.webp", "image/png")).toBe("me.png");
  });
});
