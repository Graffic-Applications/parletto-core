// Several photos in one message show as a grid, as in Slack (PCORE-897).
// Trix wraps consecutive images in <div class="attachment-gallery
// attachment-gallery--N">, kept when the message is rendered; the grid itself
// is CSS in application.css, keyed on what this adds.

// Tiles shown; from the fifth photo on, the fourth tile says "+N"
export const GALLERY_TILES = 4;

const PHOTO = "img.attachment__preview-image";

/**
 * Message HTML with each gallery of two or more photos laid out as a grid:
 * `data-gallery-count` and an `attachment-gallery--2|3|4|many` class from
 * the photos actually there (an edit or a dropped attachment can leave
 * Trix's N stale), tiles past the fourth marked `data-gallery-hidden`, and a
 * "+N" over the fourth. A gallery of one photo, or one holding anything
 * else, stays a plain stack. Returns the HTML unchanged when it has none.
 */
export const layoutImageGalleries = (html: string): string => {
  if (!html || !html.includes("attachment-gallery")) return html;

  const template = document.createElement("template");
  template.innerHTML = html;
  const galleries = template.content.querySelectorAll<HTMLElement>(
    "div.attachment-gallery"
  );
  if (galleries.length === 0) return html;

  galleries.forEach((gallery) => {
    const tiles = Array.from(gallery.children);
    Array.from(gallery.classList)
      .filter((name) => name.startsWith("attachment-gallery--"))
      .forEach((name) => gallery.classList.remove(name));
    const allPhotos =
      tiles.length > 1 &&
      tiles.every(
        (tile) =>
          tile.matches("figure.attachment") && tile.querySelector(PHOTO)
      );
    if (!allPhotos) {
      gallery.classList.remove("attachment-gallery");
      return;
    }

    const count = tiles.length;
    gallery.classList.add(
      `attachment-gallery--${count > GALLERY_TILES ? "many" : count}`
    );
    gallery.setAttribute("data-gallery-count", String(count));
    if (count <= GALLERY_TILES) return;

    tiles
      .slice(GALLERY_TILES)
      .forEach((tile) => tile.setAttribute("data-gallery-hidden", ""));
    // The hidden photos stay readable by a screen reader, so the count is
    // only for the eye
    const more = document.createElement("span");
    more.className = "attachment-gallery__more";
    more.setAttribute("aria-hidden", "true");
    more.textContent = `+${count - GALLERY_TILES}`;
    tiles[GALLERY_TILES - 1].appendChild(more);
  });
  return template.innerHTML;
};

// The photo a click on a message's content opens in the viewer, as an index
// into `photos` (all of the message's images), or undefined for a click on
// anything else. "+N" opens at the first photo it stands for.
export const clickedPhotoIndex = (
  target: Element,
  photos: Element[]
): number | undefined => {
  const more = target.closest(".attachment-gallery__more");
  if (more) {
    const shown = more.closest("figure")?.querySelector(PHOTO);
    const index = shown ? photos.indexOf(shown) : -1;
    return index === -1 ? undefined : Math.min(index + 1, photos.length - 1);
  }
  if (!target.classList.contains("attachment__preview-image")) return undefined;
  return Math.max(0, photos.indexOf(target));
};
