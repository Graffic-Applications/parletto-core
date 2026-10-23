import React from "react";
import { LinkPreview } from "../../types";

interface LinkPreviewCardProps {
  preview: LinkPreview;
}

const isHttpUrl = (url: string) => /^https?:\/\//i.test(url);

// Compact card shown under a message for the first link in it.
export const LinkPreviewCard: React.FC<LinkPreviewCardProps> = ({
  preview,
}) => {
  if (!isHttpUrl(preview.url) || (!preview.title && !preview.description)) {
    return null;
  }

  return (
    <a
      href={preview.url}
      target="_blank"
      rel="noopener noreferrer nofollow"
      data-testid="link-preview"
      className="mt-1.5 block max-w-md border-l-2 border-gray-300 hover:border-parletto-plum pl-3 py-0.5 no-underline"
    >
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
    </a>
  );
};
