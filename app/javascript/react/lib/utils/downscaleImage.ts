// Photos are resized before upload, as Slack mobile does: a phone camera's
// 3–12 MB photo becomes a JPEG of at most 2048 px on its long edge. PNG, GIF,
// SVG and everything else are sent as they are, so screenshots stay crisp and
// animations keep animating.

export const MAX_LONG_EDGE = 2048;
/** A photo this big is re-encoded even when it is small enough in pixels. */
export const MAX_PHOTO_BYTES = 2 * 1024 * 1024;
export const JPEG_QUALITY = 0.85;

const PHOTO_TYPES = new Set([
  "image/jpeg",
  "image/heic",
  "image/heif",
  "image/webp",
]);

/** Whether the file is a photo that may be resized (by its type alone). */
export function isDownscalablePhoto(file: File): boolean {
  return PHOTO_TYPES.has(file.type.toLowerCase());
}

/** Whether a decoded photo of this size needs re-encoding. */
export function needsDownscale(
  width: number,
  height: number,
  bytes: number
): boolean {
  return Math.max(width, height) > MAX_LONG_EDGE || bytes > MAX_PHOTO_BYTES;
}

/** The size that fits the long edge into MAX_LONG_EDGE, never enlarging. */
export function fitLongEdge(
  width: number,
  height: number
): { width: number; height: number } {
  const scale = Math.min(1, MAX_LONG_EDGE / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** The file's name with its extension changed to .jpg. */
export function jpegName(name: string): string {
  const dot = name.lastIndexOf(".");
  const base = dot > 0 ? name.slice(0, dot) : name || "photo";
  return `${base}.jpg`;
}

async function encodeJpeg(
  bitmap: ImageBitmap,
  width: number,
  height: number
): Promise<Blob | null> {
  if (typeof OffscreenCanvas !== "undefined") {
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext("2d");
    if (context) {
      // JPEG has no alpha: a transparent WebP would turn black
      context.fillStyle = "#fff";
      context.fillRect(0, 0, width, height);
      context.drawImage(bitmap, 0, 0, width, height);
      return canvas.convertToBlob({ type: "image/jpeg", quality: JPEG_QUALITY });
    }
  }
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.fillStyle = "#fff";
  context.fillRect(0, 0, width, height);
  context.drawImage(bitmap, 0, 0, width, height);
  return new Promise((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY)
  );
}

/**
 * A smaller JPEG of a photo, or the file itself: when it isn't a photo, is
 * small already, can't be decoded here (HEIC outside Safari) or the result
 * would not be smaller. Never throws.
 */
export async function downscaleImage(file: File): Promise<File> {
  if (!isDownscalablePhoto(file)) return file;
  if (typeof createImageBitmap !== "function") return file;

  let bitmap: ImageBitmap | null = null;
  try {
    // EXIF rotation is baked into the pixels; the JPEG carries no EXIF
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    if (!needsDownscale(bitmap.width, bitmap.height, file.size)) return file;

    const { width, height } = fitLongEdge(bitmap.width, bitmap.height);
    const blob = await encodeJpeg(bitmap, width, height);
    if (!blob || blob.size >= file.size) return file;

    return new File([blob], jpegName(file.name), {
      type: "image/jpeg",
      lastModified: file.lastModified,
    });
  } catch {
    return file;
  } finally {
    bitmap?.close?.();
  }
}
