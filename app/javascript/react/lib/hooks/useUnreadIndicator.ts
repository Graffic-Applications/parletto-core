import { useEffect, useRef } from "react";

const TITLE_PREFIX = /^\(\d+\) /;
const FAVICON_SELECTOR = 'link[rel="icon"]';
const FAVICON_SIZE = 32;
const DOT_COLOR = "#dc2626";

export function titleWithCount(title: string, count: number): string {
  const base = title.replace(TITLE_PREFIX, "");
  return count > 0 ? `(${count}) ${base}` : base;
}

function faviconLinks(): HTMLLinkElement[] {
  return Array.from(document.querySelectorAll<HTMLLinkElement>(FAVICON_SELECTOR));
}

// Draw the favicon with a red dot in its top-right corner and return it as a
// PNG data URL. Resolves to null when the image or canvas is unavailable.
function drawDottedFavicon(src: string): Promise<string | null> {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = FAVICON_SIZE;
      canvas.height = FAVICON_SIZE;
      const context = canvas.getContext("2d");
      if (!context) return resolve(null);

      context.drawImage(image, 0, 0, FAVICON_SIZE, FAVICON_SIZE);
      const radius = FAVICON_SIZE * 0.22;
      const center = FAVICON_SIZE - radius - 1;
      context.beginPath();
      context.arc(center, radius + 1, radius, 0, 2 * Math.PI);
      context.fillStyle = DOT_COLOR;
      context.fill();
      context.lineWidth = 2;
      context.strokeStyle = "#ffffff";
      context.stroke();

      try {
        resolve(canvas.toDataURL("image/png"));
      } catch {
        resolve(null);
      }
    };
    image.onerror = () => resolve(null);
    image.src = src;
  });
}

/**
 * Reflects the total unread count in the browser tab: prefixes the page title
 * with "(N) " and swaps the favicon for a copy with a red dot. Both revert
 * when the count drops to zero or the component unmounts.
 */
export function useUnreadIndicator(count: number): void {
  const originalHrefs = useRef<Map<HTMLLinkElement, string> | null>(null);
  const dottedHref = useRef<string | null>(null);

  useEffect(() => {
    document.title = titleWithCount(document.title, count);
  }, [count]);

  useEffect(() => {
    if (originalHrefs.current === null) {
      originalHrefs.current = new Map(
        faviconLinks().map((link) => [link, link.getAttribute("href") || ""])
      );
    }
    const originals = originalHrefs.current;

    const restore = () => {
      originals.forEach((href, link) => link.setAttribute("href", href));
    };

    if (count <= 0) {
      restore();
      return;
    }

    let cancelled = false;
    const apply = (href: string) => {
      originals.forEach((_, link) => link.setAttribute("href", href));
    };

    if (dottedHref.current) {
      apply(dottedHref.current);
    } else {
      // Prefer the 32px PNG: canvas cannot reliably decode .ico files.
      const entries = Array.from(originals.entries());
      const source =
        entries.find(([link]) => link.getAttribute("sizes") === "32x32")?.[1] ||
        entries.find(([link]) => link.type === "image/png")?.[1] ||
        entries[0]?.[1];
      if (source) {
        drawDottedFavicon(source).then((href) => {
          if (cancelled || !href) return;
          dottedHref.current = href;
          apply(href);
        });
      }
    }

    return () => {
      cancelled = true;
    };
  }, [count]);

  useEffect(() => {
    return () => {
      document.title = titleWithCount(document.title, 0);
      originalHrefs.current?.forEach((href, link) => link.setAttribute("href", href));
    };
  }, []);
}
