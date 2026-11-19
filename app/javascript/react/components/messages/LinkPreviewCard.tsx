import React, { useState } from "react";
import { LinkPreview } from "../../types";

interface LinkPreviewCardProps {
  preview: LinkPreview;
}

const isHttpUrl = (url: string) => /^https?:\/\//i.test(url);
// The app's /uploads path or the assets CDN
const isImageUrl = (url: string) => isHttpUrl(url) || /^\/(?!\/)/.test(url);

// Compact card shown under a message for the first link in it.
export const LinkPreviewCard: React.FC<LinkPreviewCardProps> = ({
  preview,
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

  return (
    <a
      href={preview.url}
      target="_blank"
      rel="noopener noreferrer nofollow"
      data-testid="link-preview"
      className="mt-1.5 flex w-fit max-w-md items-start gap-3 border-l-2 border-gray-300 hover:border-parletto-plum pl-3 py-0.5 no-underline"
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
};
