// A message's images and video can be hidden by the reader, as with Slack's
// collapse chevron (PCORE-903). Files and voice clips stay as they are.

/** Marks where the toggle (or, hidden, the one-line summary) goes. */
export const MEDIA_TOGGLE_HOST = "data-media-toggle-host";

export interface MessageMedia {
  images: number;
  videos: number;
  // The file names, in order
  names: string[];
}

// An image or a playable video; audio (a voice clip) and other files have
// no <img> or <video>
const isMediaFigure = (figure: Element): boolean =>
  !!figure.querySelector("img, video") && !figure.querySelector("audio");

const nameOf = (figure: Element): string =>
  figure.querySelector(".attachment__name")?.textContent?.trim() ||
  figure.querySelector("img")?.getAttribute("alt") ||
  "";

/**
 * The message HTML with an empty `<div data-media-toggle-host>` before its
 * first image or video (before the photo grid it is in, if any), and, when
 * `collapsed`, without its images and video, and the media found. Returns
 * the HTML unchanged and null when there is none.
 */
export const withMediaToggle = (
  html: string,
  collapsed: boolean
): { html: string; media: MessageMedia | null } => {
  if (!html || !/<(img|video)\b/.test(html)) return { html, media: null };

  const template = document.createElement("template");
  template.innerHTML = html;
  const figures = Array.from(
    template.content.querySelectorAll("figure.attachment")
  ).filter(isMediaFigure);
  if (figures.length === 0) return { html, media: null };

  const media: MessageMedia = {
    images: figures.filter((f) => !f.querySelector("video")).length,
    videos: figures.filter((f) => !!f.querySelector("video")).length,
    names: figures.map(nameOf),
  };

  const first = figures[0];
  const block = first.closest("div.attachment-gallery") ?? first;
  const host = document.createElement("div");
  host.setAttribute(MEDIA_TOGGLE_HOST, "");
  block.before(host);

  if (collapsed) {
    figures.forEach((figure) => {
      const gallery = figure.closest("div.attachment-gallery");
      figure.remove();
      // A grid with nothing left in it would keep its gap
      if (gallery && !gallery.querySelector("figure")) gallery.remove();
    });
  }
  return { html: template.innerHTML, media };
};

/** "image", "video", "2 images", "3 videos" or "4 attachments". */
export const mediaNoun = ({ images, videos }: MessageMedia): string => {
  const count = images + videos;
  if (count === 1) return images === 1 ? "image" : "video";
  if (videos === 0) return `${count} images`;
  if (images === 0) return `${count} videos`;
  return `${count} attachments`;
};

/** The one line a hidden block shows: one file's name, else "2 images". */
export const mediaSummary = (media: MessageMedia): string =>
  media.names.length === 1 && media.names[0] ? media.names[0] : mediaNoun(media);

/** "example.com" for a link preview's URL, or the URL if it doesn't parse. */
export const previewDomain = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};

/** "Hide 2 images" / "Show preview" in a message's menus. */
export interface MediaToggleMenuItem {
  label: string;
  collapsed: boolean;
  onToggle: () => void;
}
