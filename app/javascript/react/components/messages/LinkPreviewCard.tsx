import React, { useState } from "react";
import { X } from "lucide-react";
import { LinkPreview } from "../../types";

interface LinkPreviewCardProps {
  preview: LinkPreview;
  // The author's × (Slack's): removes the preview for everyone
  onRemove?: () => void;
}

const isHttpUrl = (url: string) => /^https?:\/\//i.test(url);
// The app's /uploads path or the assets CDN
const isImageUrl = (url: string) => isHttpUrl(url) || /^\/(?!\/)/.test(url);

// Compact card shown under a message for the first link in it. With
// onRemove, an × beside it shows on hover on a computer and always on a phone.
export const LinkPreviewCard: React.FC<LinkPreviewCardProps> = ({
  preview,
  onRemove,
}) => {
  const [thumbnailFailed, setThumbnailFailed] = useState(false);

  if (!isHttpUrl(preview.url) || (!preview.title && !preview.description)) {
    return null;
  }

  const thumbnailUrl =
    !thumbnailFailed &&
    preview.thumbnail_url &&
    isImageUrl(preview.thumbnail_url)
      ? preview.thumbnail_url
      : null;

  const card = (
    <a
      href={preview.url}
      target="_blank"
      rel="noopener noreferrer nofollow"
      data-testid="link-preview"
      // Never wider than the column: the truncated title's min-content is
      // the whole title, which would stretch w-fit past a phone's edge
      className="mt-1.5 flex w-fit max-w-[min(28rem,100%)] min-w-0 items-start gap-3 border-l-2 border-gray-300 hover:border-parletto-plum pl-3 py-0.5 no-underline"
    >
      <span className="block min-w-0 flex-1">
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
      </span>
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
