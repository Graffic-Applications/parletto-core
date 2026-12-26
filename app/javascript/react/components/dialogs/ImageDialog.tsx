import React, { useCallback, useEffect, useRef, useState } from "react";
import { Dialog, DialogContent } from "../ui/dialog";
import { useCloseOnBack } from "../../lib/hooks/useCloseOnBack";
import { useMediaQuery } from "../../lib/hooks/useMediaQuery";
import { PHONE_QUERY } from "../layout/AppToaster";

export interface ViewerImage {
  url: string;
  // The attachment link (an app URL), which opens outside the app too; the
  // image itself is on the assets CDN, which only the app can read
  downloadUrl?: string;
  // The attachment's file name, for the file handed to the share sheet
  filename?: string;
}

const canShareFiles = () =>
  typeof navigator !== "undefined" &&
  typeof navigator.share === "function" &&
  typeof navigator.canShare === "function";

const fileNameFor = (image: ViewerImage) =>
  image.filename ||
  decodeURIComponent(new URL(image.url, window.location.href).pathname.split("/").pop() || "") ||
  "image";

// The image as a File for navigator.share, fetched as soon as it shows: iOS
// only opens the share sheet from a tap, and loses the tap across a fetch.
// image.url, not downloadUrl: the assets Worker answers the app with CORS
// (or it is the app's own /uploads), while the attachment link redirects to
// a storage URL that doesn't. null until it is ready, or where the browser
// can't share files (Android's WebView: no Web Share at all).
function useShareableFile(image: ViewerImage, enabled: boolean): File | null {
  const [file, setFile] = useState<{ url: string; file: File } | null>(null);

  useEffect(() => {
    if (!enabled || !canShareFiles()) return;
    let cancelled = false;
    fetch(image.url, { credentials: "include" })
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.blob();
      })
      .then((blob) => {
        const shared = new File([blob], fileNameFor(image), {
          type: blob.type || "image/jpeg",
        });
        if (!cancelled && navigator.canShare({ files: [shared] })) {
          setFile({ url: image.url, file: shared });
        }
      })
      .catch(() => {
        // No Share button; the download link stays
      });
    return () => {
      cancelled = true;
    };
  }, [image, enabled]);

  return file?.url === image.url ? file.file : null;
}

interface ImageDialogProps {
  /** The message's images, in order; null when the viewer is closed */
  images: ViewerImage[] | null;
  /** The one that was tapped */
  startIndex?: number;
  onClose: () => void;
}

// A horizontal drag past this many pixels moves to the next or previous image
export const SWIPE_THRESHOLD = 60;
const MAX_SCALE = 4;
const DOUBLE_TAP_SCALE = 2.5;
const DOUBLE_TAP_MS = 300;
// Less movement than this is a tap, not a drag
const TAP_SLOP = 10;

interface View {
  scale: number;
  x: number;
  y: number;
  // The swipe offset while dragging at scale 1
  dragX: number;
  // Animate to this view (snap back, double-tap zoom); never while a finger
  // drives it or when moving to another image
  animate: boolean;
}

const RESTING: View = { scale: 1, x: 0, y: 0, dragX: 0, animate: false };

interface Point {
  x: number;
  y: number;
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const midpoint = (a: Point, b: Point) => ({
  x: (a.x + b.x) / 2,
  y: (a.y + b.y) / 2,
});
const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

export const ImageDialog: React.FC<ImageDialogProps> = ({
  images,
  startIndex = 0,
  onClose,
}) => {
  const open = !!images && images.length > 0;
  useCloseOnBack(open, onClose);
  if (!open) return null;

  // A new set of images (another tap) starts over at the tapped one
  return (
    <ImageViewer
      key={`${startIndex}:${images.map((image) => image.url).join("|")}`}
      images={images}
      startIndex={clamp(startIndex, 0, images.length - 1)}
      onClose={onClose}
    />
  );
};

const ImageViewer: React.FC<{
  images: ViewerImage[];
  startIndex: number;
  onClose: () => void;
}> = ({ images, startIndex, onClose }) => {
  const [index, setIndex] = useState(startIndex);
  const [view, setView] = useState<View>(RESTING);
  const viewRef = useRef(view);
  viewRef.current = view;

  const count = images.length;
  const image = images[index];

  // On a phone: full-bleed black, and Share (Save to Photos, send it on)
  // in place of Download where the browser can share the file
  const phone = useMediaQuery(PHONE_QUERY);
  const shareFile = useShareableFile(image, phone);
  const downloadRef = useRef<HTMLAnchorElement>(null);
  const [shareFailed, setShareFailed] = useState(false);

  const share = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!shareFile) return;
    try {
      await navigator.share({ files: [shareFile] });
    } catch (error) {
      // Dismissing the sheet is fine; anything else falls back to the download
      if ((error as DOMException)?.name === "AbortError") return;
      setShareFailed(true);
    }
  };

  // The Download link replaced the Share button: start it
  useEffect(() => {
    if (shareFailed) downloadRef.current?.click();
  }, [shareFailed]);

  const go = useCallback(
    (step: number) => {
      const next = clamp(index + step, 0, count - 1);
      if (next === index) return;
      setIndex(next);
      setView(RESTING);
    },
    [index, count],
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") {
        e.preventDefault();
        go(1);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        go(-1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [go]);

  // Gestures: one finger swipes (or pans a zoomed image), two pinch
  const stageRef = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, Point>());
  const gesture = useRef({
    start: { x: 0, y: 0 } as Point,
    startView: RESTING,
    startDistance: 0,
    startMid: { x: 0, y: 0 } as Point,
    moved: false,
    // Where the finger went down: once a drag captures the pointer, later
    // events target the stage
    onImage: false,
  });
  const lastTap = useRef<{ at: number; point: Point } | null>(null);
  const lastPointerType = useRef<string>("mouse");
  // A drag ends with a click on the backdrop, which must not close
  const suppressClick = useRef(false);

  const rebase = () => {
    const points = [...pointers.current.values()];
    const g = gesture.current;
    g.startView = viewRef.current;
    if (points.length >= 2) {
      g.startDistance = distance(points[0], points[1]) || 1;
      g.startMid = midpoint(points[0], points[1]);
    } else if (points.length === 1) {
      g.start = points[0];
    }
  };

  // Keep a zoomed image from being dragged off the screen
  const clampPan = (scale: number, x: number, y: number) => {
    const rect = stageRef.current?.getBoundingClientRect();
    const maxX = ((scale - 1) * (rect?.width || window.innerWidth)) / 2;
    const maxY = ((scale - 1) * (rect?.height || window.innerHeight)) / 2;
    return { x: clamp(x, -maxX, maxX), y: clamp(y, -maxY, maxY) };
  };

  const zoomAt = (point: Point) => {
    if (viewRef.current.scale > 1) {
      setView({ ...RESTING, animate: true });
      return;
    }
    // Keep the tapped point under the finger
    const rect = stageRef.current?.getBoundingClientRect();
    const cx = rect ? rect.left + rect.width / 2 : window.innerWidth / 2;
    const cy = rect ? rect.top + rect.height / 2 : window.innerHeight / 2;
    const scale = DOUBLE_TAP_SCALE;
    const pan = clampPan(
      scale,
      (1 - scale) * (point.x - cx),
      (1 - scale) * (point.y - cy),
    );
    setView({ scale, ...pan, dragX: 0, animate: true });
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest("button, a")) return;
    lastPointerType.current = e.pointerType;
    if (pointers.current.size === 0) {
      gesture.current.moved = false;
      gesture.current.onImage = !!(e.target as HTMLElement).closest(
        "[data-image-viewer-card]",
      );
      suppressClick.current = false;
    }
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    rebase();
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current;
    const points = [...pointers.current.values()];

    const dx = points[0].x - g.start.x;
    const dy = points[0].y - g.start.y;
    if (points.length < 2 && !g.moved && Math.hypot(dx, dy) < TAP_SLOP) return;
    g.moved = true;
    // Captured only once it is a drag, so a tap's click keeps its target
    e.currentTarget.setPointerCapture?.(e.pointerId);

    if (points.length >= 2) {
      const scale = clamp(
        (g.startView.scale * distance(points[0], points[1])) / g.startDistance,
        1,
        MAX_SCALE,
      );
      const mid = midpoint(points[0], points[1]);
      const pan = clampPan(
        scale,
        g.startView.x + mid.x - g.startMid.x,
        g.startView.y + mid.y - g.startMid.y,
      );
      setView({ scale, ...pan, dragX: 0, animate: false });
      return;
    }

    const current = viewRef.current;
    if (current.scale > 1) {
      const pan = clampPan(
        current.scale,
        g.startView.x + dx,
        g.startView.y + dy,
      );
      setView({ ...current, ...pan, animate: false });
    } else if (count > 1) {
      setView({ ...RESTING, dragX: dx });
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return;
    const end = { x: e.clientX, y: e.clientY };
    pointers.current.delete(e.pointerId);
    const g = gesture.current;
    if (g.moved) suppressClick.current = true;

    // One finger of a pinch lifted: the other carries on from here
    if (pointers.current.size > 0) {
      rebase();
      return;
    }

    const current = viewRef.current;
    if (current.scale > 1) {
      // A pinch that ends nearly unzoomed snaps back to fit
      if (current.scale < 1.05) setView({ ...RESTING, animate: true });
    } else if (current.dragX <= -SWIPE_THRESHOLD && index < count - 1) {
      go(1);
    } else if (current.dragX >= SWIPE_THRESHOLD && index > 0) {
      go(-1);
    } else if (current.dragX !== 0) {
      setView({ ...RESTING, animate: true });
    }

    // A double tap on the image zooms in, or back out
    if (g.moved || e.pointerType === "mouse") return;
    const onImage = g.onImage;
    const now = Date.now();
    const previous = lastTap.current;
    if (
      onImage &&
      previous &&
      now - previous.at < DOUBLE_TAP_MS &&
      distance(previous.point, end) < TAP_SLOP * 3
    ) {
      lastTap.current = null;
      zoomAt(end);
    } else {
      lastTap.current = onImage ? { at: now, point: end } : null;
    }
  };

  const onPointerCancel = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size > 0) rebase();
    else if (viewRef.current.dragX !== 0)
      setView({ ...RESTING, animate: true });
  };

  // The content fills the viewport so the overlay is never reachable; any
  // click that lands on the empty area around the image closes the dialog.
  const closeOnBackdropClick = (e: React.MouseEvent) => {
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    if (e.target === e.currentTarget) onClose();
  };

  // A mouse double-click zooms; touch has its own double tap above
  const onDoubleClick = (e: React.MouseEvent) => {
    if (lastPointerType.current !== "mouse") return;
    zoomAt({ x: e.clientX, y: e.clientY });
  };

  const transform = `translate3d(${view.x + view.dragX}px, ${view.y}px, 0) scale(${view.scale})`;
  const controlClass =
    "text-white hover:text-gray-300 transition-colors flex items-center justify-center w-11 h-11 rounded-full bg-black/50 hover:bg-black/70 backdrop-blur-sm";

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent
        showClose={false}
        className="inset-0 translate-x-0 translate-y-0 w-full h-full max-w-none overflow-hidden p-0 border-none bg-black sm:bg-transparent shadow-none sm:rounded-none"
        onClick={closeOnBackdropClick}
      >
        {count > 1 && (
          <div
            className="fixed top-4 left-4 z-20 flex items-center h-11 px-4 rounded-full bg-black/50 backdrop-blur-sm text-white text-sm font-medium tabular-nums"
            data-image-viewer-counter
            aria-live="polite"
          >
            {index + 1} of {count}
          </div>
        )}
        <div className="fixed top-4 right-4 z-20 flex items-center gap-3">
          {shareFile && !shareFailed ? (
            <button
              onClick={share}
              className={controlClass}
              aria-label="Share image"
            >
              <svg
                className="w-5 h-5"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                  d="M12 15V3m0 0L8 7m4-4l4 4M7 11H6a2 2 0 00-2 2v6a2 2 0 002 2h12a2 2 0 002-2v-6a2 2 0 00-2-2h-1"
                />
              </svg>
            </button>
          ) : (
            <a
              ref={downloadRef}
              href={image.downloadUrl || image.url}
              download
              className={`${controlClass} cursor-pointer`}
              aria-label="Download image"
              onClick={(e) => e.stopPropagation()}
            >
              <svg
                className="w-5 h-5"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                  d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"
                />
              </svg>
            </a>
          )}
          <button onClick={onClose} className={controlClass} aria-label="Close">
            <svg
              className="w-5 h-5"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M6 18L18 6M6 6l12 12"
              />
            </svg>
          </button>
        </div>
        {count > 1 && (
          <>
            {/* Hidden, not removed, at either end so nothing shifts */}
            <button
              onClick={() => go(-1)}
              disabled={index === 0}
              className={`${controlClass} fixed left-2 sm:left-4 top-1/2 -translate-y-1/2 z-20 disabled:invisible`}
              aria-label="Previous image"
            >
              <svg
                className="w-6 h-6"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                  d="M15 19l-7-7 7-7"
                />
              </svg>
            </button>
            <button
              onClick={() => go(1)}
              disabled={index === count - 1}
              className={`${controlClass} fixed right-2 sm:right-4 top-1/2 -translate-y-1/2 z-20 disabled:invisible`}
              aria-label="Next image"
            >
              <svg
                className="w-6 h-6"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                  d="M9 5l7 7-7 7"
                />
              </svg>
            </button>
          </>
        )}
        <div
          ref={stageRef}
          className="w-full h-full flex items-center justify-center sm:p-4 touch-none select-none"
          data-image-dialog-backdrop
          onClick={closeOnBackdropClick}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerCancel}
        >
          <div
            className={`relative sm:bg-white sm:rounded-lg overflow-hidden max-w-full sm:max-w-[90vw] sm:max-h-[90vh] flex items-center justify-center sm:p-4 will-change-transform ${
              view.animate
                ? "motion-safe:transition-transform motion-safe:duration-200"
                : ""
            }`}
            style={{ transform }}
            data-image-viewer-card
            data-scale={view.scale}
            onDoubleClick={onDoubleClick}
          >
            <img
              src={image.url}
              alt={count > 1 ? `Image ${index + 1} of ${count}` : ""}
              className="max-w-full max-h-[100dvh] sm:max-h-[85vh] object-contain sm:rounded"
              style={{ display: "block" }}
              draggable={false}
            />
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
