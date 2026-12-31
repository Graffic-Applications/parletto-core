import React, { useEffect, useRef, useState } from "react";
import { ZoomIn, ZoomOut } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  PHONE_DIALOG_BODY,
} from "../ui/dialog";
import { Button } from "../ui/Button";
import {
  Crop,
  MAX_ZOOM,
  clampCrop,
  cropSide,
  imagePlacement,
  initialCrop,
  panCrop,
  renderCrop,
  zoomCrop,
} from "../../lib/utils/photoCrop";

interface PhotoCropDialogProps {
  /** The picked photo; null keeps the dialog closed */
  file: File | null;
  /** Gets the cropped square */
  onSave: (cropped: File) => void;
  onCancel: () => void;
}

// The photo on screen is drawn at most this many pixels on its longer side;
// Save crops from the full-size bitmap
const DISPLAY_SIZE = 1024;

// The whole photo, drawn from the decoded bitmap and placed (as percentages)
// so that the frame shows the crop. A canvas rather than an <img>, so no URL
// made from the file ever reaches the DOM.
const PhotoCanvas: React.FC<{
  bitmap: ImageBitmap;
  style: React.CSSProperties;
  maxSize: number;
}> = ({ bitmap, style, maxSize }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const scale = Math.min(1, maxSize / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  useEffect(() => {
    ref.current?.getContext("2d")?.drawImage(bitmap, 0, 0, width, height);
  }, [bitmap, width, height]);

  return (
    <canvas
      ref={ref}
      width={width}
      height={height}
      aria-hidden="true"
      className="absolute max-w-none select-none"
      style={style}
    />
  );
};

// A key press moves the frame by this share of its side, or zooms by this factor
const KEY_STEP = 0.05;
const KEY_ZOOM = 1.1;

/**
 * Frames a profile photo before it is uploaded, as Slack's "adjust the
 * framing": drag (or the arrow keys) to move it, pinch, the wheel, the
 * slider or +/- to zoom. The round guide and preview match the avatars.
 */
export const PhotoCropDialog: React.FC<PhotoCropDialogProps> = ({ file, onSave, onCancel }) => {
  const [bitmap, setBitmap] = useState<ImageBitmap | null>(null);
  const [crop, setCrop] = useState<Crop>({ cx: 0, cy: 0, zoom: 1 });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());

  // Decoded in code (EXIF orientation applied), never through a URL
  useEffect(() => {
    setBitmap(null);
    setSaving(false);
    setError(null);
    if (!file) return;
    let cancelled = false;
    let decoded: ImageBitmap | null = null;
    createImageBitmap(file, { imageOrientation: "from-image" })
      .then((result) => {
        decoded = result;
        if (cancelled) return result.close();
        setCrop(initialCrop(result.width, result.height));
        setBitmap(result);
      })
      .catch(() => !cancelled && setError("Could not read this image."));
    return () => {
      cancelled = true;
      decoded?.close();
    };
  }, [file]);

  const natural = bitmap && { width: bitmap.width, height: bitmap.height };

  const pan = (dx: number, dy: number) => {
    const frame = frameRef.current;
    if (!natural || !frame?.clientWidth) return;
    setCrop((c) => panCrop(c, dx, dy, frame.clientWidth, natural.width, natural.height));
  };

  const zoomTo = (zoom: (current: number) => number) => {
    if (!natural) return;
    setCrop((c) => zoomCrop(c, zoom(c.zoom), natural.width, natural.height));
  };

  const save = async () => {
    if (!file || !bitmap || saving) return;
    setSaving(true);
    try {
      onSave(await renderCrop(bitmap, crop, file));
    } catch (err: unknown) {
      setError((err as { message?: string }).message || "Could not crop the photo.");
      setSaving(false);
    }
  };

  // One finger (or the mouse) drags; two pinch, zooming by the change in
  // their distance and panning by their midpoint.
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const previous = pointers.current.get(e.pointerId);
    if (!previous) return;
    const before = [...pointers.current.values()];
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (before.length === 1) {
      pan(e.clientX - previous.x, e.clientY - previous.y);
      return;
    }
    const after = [...pointers.current.values()];
    const distance = (p: { x: number; y: number }[]) =>
      Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y);
    const middle = (p: { x: number; y: number }[]) => ({
      x: (p[0].x + p[1].x) / 2,
      y: (p[0].y + p[1].y) / 2,
    });
    if (distance(before) > 0) zoomTo((z) => (z * distance(after)) / distance(before));
    pan(middle(after).x - middle(before).x, middle(after).y - middle(before).y);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    pointers.current.delete(e.pointerId);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!natural) return;
    const target = e.target as HTMLElement;
    const onSlider = target instanceof HTMLInputElement && target.type === "range";
    const arrows: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    if (e.key in arrows && !onSlider) {
      e.preventDefault();
      const [x, y] = arrows[e.key];
      // The frame moves, so the photo goes the other way under it
      setCrop((c) => {
        const step = cropSide(c.zoom, natural.width, natural.height) * KEY_STEP;
        return clampCrop(
          { ...c, cx: c.cx + x * step, cy: c.cy + y * step },
          natural.width,
          natural.height,
        );
      });
    } else if (e.key === "+" || e.key === "=") {
      e.preventDefault();
      zoomTo((z) => z * KEY_ZOOM);
    } else if (e.key === "-" || e.key === "_") {
      e.preventDefault();
      zoomTo((z) => z / KEY_ZOOM);
    } else if (e.key === "Enter" && !(target instanceof HTMLButtonElement)) {
      e.preventDefault();
      save();
    }
  };

  const photo = (maxSize: number) =>
    bitmap && (
      <PhotoCanvas
        bitmap={bitmap}
        maxSize={maxSize}
        style={imagePlacement(crop, bitmap.width, bitmap.height)}
      />
    );

  return (
    <Dialog open={!!file} onOpenChange={(open) => !open && !saving && onCancel()}>
      <DialogContent
        className="sm:max-w-md"
        fullScreenOnPhone
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          frameRef.current?.focus();
        }}
        onKeyDown={handleKeyDown}
      >
        <div className={`grid content-start gap-4 ${PHONE_DIALOG_BODY}`}>
          <DialogHeader className="text-left">
            <DialogTitle className="text-xl font-semibold text-gray-900">
              Adjust your photo
            </DialogTitle>
            <DialogDescription className="text-gray-600">
              Drag the photo to frame it and zoom to fit. Arrow keys move it, + and − zoom.
            </DialogDescription>
          </DialogHeader>

          <div
            ref={frameRef}
            tabIndex={0}
            role="group"
            aria-label="Photo framing"
            data-testid="photo-crop-frame"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onWheel={(e) => zoomTo((z) => z * Math.exp(-e.deltaY * 0.002))}
            className="relative mx-auto aspect-square w-full max-w-80 overflow-hidden rounded-md bg-gray-900 cursor-grab active:cursor-grabbing touch-none focus:outline-none focus-visible:ring-2 focus-visible:ring-parletto-plum focus-visible:ring-offset-2"
          >
            {photo(DISPLAY_SIZE)}
            {/* The avatar's circle; the corners are cut off where it is shown */}
            <div className="pointer-events-none absolute inset-0 rounded-full shadow-[0_0_0_9999px_rgba(0,0,0,0.5)] ring-2 ring-white/80" />
          </div>

          <div className="mx-auto flex w-full max-w-80 items-center gap-3">
            <ZoomOut className="h-4 w-4 shrink-0 text-gray-500" aria-hidden="true" />
            <input
              type="range"
              aria-label="Zoom"
              min={1}
              max={MAX_ZOOM}
              step={0.01}
              value={crop.zoom}
              disabled={!natural}
              onChange={(e) => zoomTo(() => Number(e.target.value))}
              className="min-w-0 flex-1 accent-parletto-plum"
            />
            <ZoomIn className="h-4 w-4 shrink-0 text-gray-500" aria-hidden="true" />
            <div
              data-testid="photo-crop-preview"
              aria-hidden="true"
              className="relative ml-2 h-12 w-12 shrink-0 overflow-hidden rounded-full border-2 border-gray-200 bg-gray-100"
            >
              {photo(256)}
            </div>
          </div>

          {error && <p className="text-sm text-error">{error}</p>}
        </div>

        <DialogFooter className="flex justify-end gap-3 sm:justify-end">
          <Button variant="outline" onClick={onCancel} disabled={saving} className="max-md:h-11">
            Cancel
          </Button>
          <Button onClick={save} disabled={!natural || saving} className="max-md:h-11">
            {saving ? "Saving..." : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
