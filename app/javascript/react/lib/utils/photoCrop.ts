// Square crop of a profile photo (PhotoCropDialog). A crop is the centre of
// the frame in image pixels and a zoom: at zoom 1 the frame's side is the
// image's shorter side, at zoom 2 half of it, and so on.

export interface Crop {
  cx: number;
  cy: number;
  zoom: number;
}

export interface SourceRect {
  sx: number;
  sy: number;
  size: number;
}

export const MAX_ZOOM = 4;
export const MAX_OUTPUT_SIZE = 512;

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max);

/** The frame's side in image pixels */
export const cropSide = (zoom: number, width: number, height: number) =>
  Math.min(width, height) / zoom;

/** The whole shorter side, centred: a square photo is already framed */
export const initialCrop = (width: number, height: number): Crop => ({
  cx: width / 2,
  cy: height / 2,
  zoom: 1,
});

/** Keeps the zoom in range and the frame inside the image */
export const clampCrop = (crop: Crop, width: number, height: number): Crop => {
  const zoom = clamp(crop.zoom, 1, MAX_ZOOM);
  const half = cropSide(zoom, width, height) / 2;
  return {
    zoom,
    cx: clamp(crop.cx, half, width - half),
    cy: clamp(crop.cy, half, height - half),
  };
};

/** The part of the image the frame covers */
export const cropSourceRect = (crop: Crop, width: number, height: number): SourceRect => {
  const { cx, cy, zoom } = clampCrop(crop, width, height);
  const size = cropSide(zoom, width, height);
  return { sx: cx - size / 2, sy: cy - size / 2, size };
};

/**
 * Dragging the photo by (dx, dy) screen pixels in a frame `viewport` pixels
 * wide: the photo follows the finger, so the frame moves the other way.
 */
export const panCrop = (
  crop: Crop,
  dx: number,
  dy: number,
  viewport: number,
  width: number,
  height: number,
): Crop => {
  const imagePerScreen = cropSide(crop.zoom, width, height) / viewport;
  return clampCrop(
    { ...crop, cx: crop.cx - dx * imagePerScreen, cy: crop.cy - dy * imagePerScreen },
    width,
    height,
  );
};

/** Zooms about the frame's centre */
export const zoomCrop = (crop: Crop, zoom: number, width: number, height: number): Crop =>
  clampCrop({ ...crop, zoom }, width, height);

/**
 * Where the photo sits in the frame, as percentages of the frame, so the
 * frame and the round preview need not know their size.
 */
export const imagePlacement = (crop: Crop, width: number, height: number) => {
  const { cx, cy, zoom } = clampCrop(crop, width, height);
  const side = cropSide(zoom, width, height);
  return {
    left: `${(0.5 - cx / side) * 100}%`,
    top: `${(0.5 - cy / side) * 100}%`,
    width: `${(width / side) * 100}%`,
    height: `${(height / side) * 100}%`,
  };
};

/** Never upscaled, at most 512 */
export const outputSize = (sourceSize: number) =>
  Math.max(1, Math.min(MAX_OUTPUT_SIZE, Math.round(sourceSize)));

/** JPEG stays JPEG; anything else may be transparent, so PNG */
export const outputType = (inputType: string) =>
  inputType === "image/jpeg" ? "image/jpeg" : "image/png";

export const outputName = (inputName: string, type: string) =>
  `${inputName.replace(/\.[^.]*$/, "") || "photo"}.${type === "image/jpeg" ? "jpg" : "png"}`;

/** Draws the framed square to a canvas and returns it as a file */
export const renderCrop = (
  image: HTMLImageElement,
  crop: Crop,
  file: File,
): Promise<File> => {
  const { sx, sy, size } = cropSourceRect(crop, image.naturalWidth, image.naturalHeight);
  const side = outputSize(size);
  const type = outputType(file.type);
  const canvas = document.createElement("canvas");
  canvas.width = side;
  canvas.height = side;
  const context = canvas.getContext("2d");
  if (!context) return Promise.reject(new Error("Could not crop the photo."));
  context.imageSmoothingQuality = "high";
  context.drawImage(image, sx, sy, size, size, 0, 0, side, side);
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) =>
        blob
          ? resolve(new File([blob], outputName(file.name, type), { type }))
          : reject(new Error("Could not crop the photo.")),
      type,
      0.92,
    );
  });
};
