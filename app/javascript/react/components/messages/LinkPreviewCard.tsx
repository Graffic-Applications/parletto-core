import React, { useEffect, useRef, useState } from "react";
import { Play, X } from "lucide-react";
import { LinkPreview } from "../../types";
import { videoEmbed } from "../../lib/utils/videoEmbed";

interface LinkPreviewCardProps {
  preview: LinkPreview;
  // The author's × (Slack's): removes the preview for everyone
  onRemove?: () => void;
}

const isHttpUrl = (url: string) => /^https?:\/\//i.test(url);
// The app's /uploads path or the assets CDN
const isImageUrl = (url: string) => isHttpUrl(url) || /^\/(?!\/)/.test(url);

// The one playing embed in the page: opening another closes it
let closeActiveEmbed: (() => void) | null = null;

// Compact card shown under a message for the first link in it. With
// onRemove, an × beside it shows on hover on a computer and always on a phone.
export const LinkPreviewCard: React.FC<LinkPreviewCardProps> = ({
  preview,
  onRemove,
}) => {
  const [thumbnailFailed, setThumbnailFailed] = useState(false);
  const [playing, setPlaying] = useState(false);
  const closeRef = useRef(() => setPlaying(false));

  // Unmounted while playing (scrolled away, preview removed): forget it
  useEffect(
    () => () => {
      if (closeActiveEmbed === closeRef.current) closeActiveEmbed = null;
    },
    []
  );

  if (!isHttpUrl(preview.url) || (!preview.title && !preview.description)) {
    return null;
  }

  const thumbnailUrl =
    !thumbnailFailed &&
    preview.thumbnail_url &&
    isImageUrl(preview.thumbnail_url)
      ? preview.thumbnail_url
      : null;

  const video = videoEmbed(preview.url);

  const play = () => {
    if (closeActiveEmbed !== closeRef.current) closeActiveEmbed?.();
    closeActiveEmbed = closeRef.current;
    setPlaying(true);
  };

  const stop = () => {
    if (closeActiveEmbed === closeRef.current) closeActiveEmbed = null;
    setPlaying(false);
  };

  const text = (
    <>
      {preview.site_name && (
        <span className="block text-xs text-gray-500 truncate">
          {preview.site_name}
        </span>
      )}
      {preview.title && (
        <span className="block text-sm font-medium text-parletto-plum truncate">
          {preview.title}
        </span>
      )}
      {preview.description && (
        <span className="block text-xs text-gray-600 line-clamp-2">
          {preview.description}
        </span>
      )}
    </>
  );

  // A YouTube or Vimeo link, as Slack's video unfurl: the text links to the
  // page, and the thumbnail (or a grey frame) plays the video in place.
  // Nothing loads from the video's host before the click.
  const videoCard = video && (
    <div
      data-testid="link-preview"
      data-video-provider={video.provider}
      className="mt-1.5 flex w-[min(28rem,100%)] min-w-0 flex-col gap-1.5 border-l-2 border-gray-300 hover:border-parletto-plum pl-3 py-0.5"
    >
      <a
        href={preview.url}
        target="_blank"
        rel="noopener noreferrer nofollow"
        data-testid="link-preview-link"
        className="block min-w-0 no-underline"
      >
        {text}
      </a>
      <div className="relative aspect-video w-full overflow-hidden rounded bg-gray-200">
        {playing ? (
          <>
            <iframe
              src={video.embedUrl}
              title={preview.title || "Video"}
              allow="autoplay; fullscreen; picture-in-picture"
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
              data-testid="link-preview-embed"
              className="absolute inset-0 h-full w-full border-0"
            />
            <button
              type="button"
              onClick={stop}
              aria-label="Close video"
              title="Close video"
              data-testid="link-preview-close-video"
              className="absolute right-1.5 top-1.5 rounded-full bg-black/60 p-1 text-white hover:bg-black/80 cursor-pointer"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={play}
            aria-label={`Play video${preview.title ? `: ${preview.title}` : ""}`}
            data-testid="link-preview-play"
            className="group/play absolute inset-0 flex h-full w-full items-center justify-center cursor-pointer"
          >
            {thumbnailUrl && (
              <img
                src={thumbnailUrl}
                alt=""
                loading="lazy"
                onError={() => setThumbnailFailed(true)}
                data-testid="link-preview-thumbnail"
                className="absolute inset-0 h-full w-full object-cover"
              />
            )}
            <span className="relative flex h-12 w-16 items-center justify-center rounded-xl bg-black/60 text-white group-hover/play:bg-black/80">
              <Play className="h-6 w-6 fill-current" aria-hidden="true" />
            </span>
          </button>
        )}
      </div>
    </div>
  );

  const card = videoCard || (
    <a
      href={preview.url}
      target="_blank"
      rel="noopener noreferrer nofollow"
      data-testid="link-preview"
      // Never wider than the column: the truncated title's min-content is
      // the whole title, which would stretch w-fit past a phone's edge
      className="mt-1.5 flex w-fit max-w-[min(28rem,100%)] min-w-0 items-start gap-3 border-l-2 border-gray-300 hover:border-parletto-plum pl-3 py-0.5 no-underline"
    >
      <span className="block min-w-0 flex-1">{text}</span>
      {/* Only the same-origin thumbnail: image_url is on the page's host */}
      {thumbnailUrl && (
        <img
          src={thumbnailUrl}
          alt=""
          loading="lazy"
          onError={() => setThumbnailFailed(true)}
          data-testid="link-preview-thumbnail"
          className="h-14 w-14 shrink-0 rounded object-cover bg-gray-100"
        />
      )}
    </a>
  );

  if (!onRemove) return card;

  return (
    <div className="group/preview flex items-start gap-1">
      {card}
      <button
        type="button"
        onClick={onRemove}
        aria-label="Remove link preview"
        title="Remove link preview"
        data-testid="link-preview-remove"
        className="mt-1.5 shrink-0 rounded p-0.5 text-gray-400 hover:text-gray-700 hover:bg-gray-200 opacity-0 group-hover/preview:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100 pointer-coarse:p-2.5 pointer-coarse:-m-2 cursor-pointer"
      >
        <X className="w-4 h-4" aria-hidden="true" />
      </button>
    </div>
  );
};
