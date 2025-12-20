import { useEffect, useRef } from "react";
import {
  refreshPresignedUrl,
  extractBlobKeyFromUrl,
  isR2Url,
} from "../utils/attachmentUrls";

interface UseAttachmentUrlRefreshOptions {
  messageId: number;
  organizationId: number;
  messageContentRef: React.RefObject<HTMLDivElement | null>;
}

/**
 * Extract SGID from an element or its parent figure
 * Checks multiple sources: data-attachment-sgid, data-sgid, data-trix-attachment JSON
 */
function extractSgid(element: HTMLElement): string | null {
  // First, check the element itself
  const directSgid = element.getAttribute("data-sgid") || element.dataset.sgid;
  if (directSgid) return directSgid;

  // Check parent figure for data-attachment-sgid
  const figure = element.closest("figure[data-attachment-sgid]");
  if (figure) {
    const figureSgid = figure.getAttribute("data-attachment-sgid");
    if (figureSgid) return figureSgid;
  }

  // Check data-trix-attachment JSON attribute (on figure or element)
  const trixAttachment = (figure || element).getAttribute(
    "data-trix-attachment"
  );
  if (trixAttachment) {
    try {
      // Validate JSON is parseable (some attachments store metadata here)
      JSON.parse(trixAttachment);
    } catch {
      // Invalid JSON, ignore
    }
  }

  // Check for action-text-attachment tag (unprocessed HTML)
  const actionTextAttachment = element.closest("action-text-attachment");
  if (actionTextAttachment) {
    const sgid = actionTextAttachment.getAttribute("sgid");
    if (sgid) return sgid;
  }

  return null;
}

/**
 * Hook to handle refreshing presigned URLs for attachments in message content
 * Sets up error handlers on images/videos/audio to refresh URLs when they fail to load
 */
export function useAttachmentUrlRefresh({
  messageId,
  organizationId,
  messageContentRef,
}: UseAttachmentUrlRefreshOptions) {
  const refreshedUrlsRef = useRef<Map<string, string>>(new Map());

  useEffect(() => {
    const container = messageContentRef.current;
    if (!container || !organizationId) return;

    const handleImageError = async (event: Event) => {
      const img = event.target as HTMLImageElement;
      if (!(img instanceof HTMLImageElement) || !isR2Url(img.src)) return;

      // Check if we've already refreshed this URL
      const originalUrl = img.dataset.originalUrl || img.src;
      if (refreshedUrlsRef.current.has(originalUrl)) {
        img.src = refreshedUrlsRef.current.get(originalUrl)!;
        return;
      }

      // Get SGID from the image or its parent figure
      const sgid = extractSgid(img);

      // If no SGID, try to extract blob key from URL
      let blobKey: string | null = null;
      if (!sgid) {
        blobKey = extractBlobKeyFromUrl(img.src, organizationId);
      }

      if (!sgid && !blobKey) {
        console.warn(
          "[ATTACHMENT_URLS] Could not refresh URL: no SGID or blob key"
        );
        return;
      }

      // Show loading state
      img.style.opacity = "0.6";

      try {
        const freshUrl = await refreshPresignedUrl({
          organizationId,
          sgid: sgid || undefined,
          blobKey: blobKey || undefined,
          currentUrl: originalUrl,
        });

        if (freshUrl) {
          // Store the refreshed URL
          refreshedUrlsRef.current.set(originalUrl, freshUrl);
          img.dataset.originalUrl = originalUrl;
          img.src = freshUrl;
          img.style.opacity = "1";
        } else {
          img.style.opacity = "1";
        }
      } catch (error) {
        console.error("[ATTACHMENT_URLS] Error refreshing image URL:", error);
        img.style.opacity = "1";
      }
    };

    const handleVideoError = async (event: Event) => {
      const video = event.target as HTMLVideoElement;
      if (!(video instanceof HTMLVideoElement) || !isR2Url(video.src)) return;

      // Check if we've already refreshed this URL
      const originalUrl = video.dataset.originalUrl || video.src;
      if (refreshedUrlsRef.current.has(originalUrl)) {
        video.src = refreshedUrlsRef.current.get(originalUrl)!;
        return;
      }

      // Get SGID from the video or its parent figure
      const sgid = extractSgid(video);

      // If no SGID, try to extract blob key from URL
      let blobKey: string | null = null;
      if (!sgid) {
        blobKey = extractBlobKeyFromUrl(video.src, organizationId);
      }

      if (!sgid && !blobKey) {
        console.warn(
          "[ATTACHMENT_URLS] Could not refresh URL: no SGID or blob key"
        );
        return;
      }

      // Show loading state
      video.style.opacity = "0.6";

      try {
        const freshUrl = await refreshPresignedUrl({
          organizationId,
          sgid: sgid || undefined,
          blobKey: blobKey || undefined,
          currentUrl: originalUrl,
        });

        if (freshUrl) {
          // Store the refreshed URL
          refreshedUrlsRef.current.set(originalUrl, freshUrl);
          video.dataset.originalUrl = originalUrl;
          video.src = freshUrl;
          video.style.opacity = "1";
        } else {
          video.style.opacity = "1";
        }
      } catch (error) {
        console.error("[ATTACHMENT_URLS] Error refreshing video URL:", error);
        video.style.opacity = "1";
      }
    };

    const handleAudioError = async (event: Event) => {
      const audio = event.target as HTMLAudioElement;
      if (!(audio instanceof HTMLAudioElement) || !isR2Url(audio.src)) return;

      // Check if we've already refreshed this URL
      const originalUrl = audio.dataset.originalUrl || audio.src;
      if (refreshedUrlsRef.current.has(originalUrl)) {
        audio.src = refreshedUrlsRef.current.get(originalUrl)!;
        return;
      }

      // Get SGID from the audio or its parent figure
      const sgid = extractSgid(audio);

      // If no SGID, try to extract blob key from URL
      let blobKey: string | null = null;
      if (!sgid) {
        blobKey = extractBlobKeyFromUrl(audio.src, organizationId);
      }

      if (!sgid && !blobKey) {
        console.warn(
          "[ATTACHMENT_URLS] Could not refresh URL: no SGID or blob key"
        );
        return;
      }

      // Show loading state
      audio.style.opacity = "0.6";

      try {
        const freshUrl = await refreshPresignedUrl({
          organizationId,
          sgid: sgid || undefined,
          blobKey: blobKey || undefined,
          currentUrl: originalUrl,
        });

        if (freshUrl) {
          // Store the refreshed URL
          refreshedUrlsRef.current.set(originalUrl, freshUrl);
          audio.dataset.originalUrl = originalUrl;
          audio.src = freshUrl;
          audio.style.opacity = "1";
        } else {
          audio.style.opacity = "1";
        }
      } catch (error) {
        console.error("[ATTACHMENT_URLS] Error refreshing audio URL:", error);
        audio.style.opacity = "1";
      }
    };

    const handleSourceError = async (event: Event) => {
      const source = event.target as HTMLSourceElement;
      if (!(source instanceof HTMLSourceElement) || !isR2Url(source.src))
        return;

      // Check if we've already refreshed this URL
      const originalUrl = source.dataset.originalUrl || source.src;
      if (refreshedUrlsRef.current.has(originalUrl)) {
        source.src = refreshedUrlsRef.current.get(originalUrl)!;
        return;
      }

      // Get SGID from the source or its parent figure
      const sgid = extractSgid(source);

      // If no SGID, try to extract blob key from URL
      let blobKey: string | null = null;
      if (!sgid) {
        blobKey = extractBlobKeyFromUrl(source.src, organizationId);
      }

      if (!sgid && !blobKey) {
        console.warn(
          "[ATTACHMENT_URLS] Could not refresh URL: no SGID or blob key"
        );
        return;
      }

      try {
        const freshUrl = await refreshPresignedUrl({
          organizationId,
          sgid: sgid || undefined,
          blobKey: blobKey || undefined,
          currentUrl: originalUrl,
        });

        if (freshUrl) {
          // Store the refreshed URL
          refreshedUrlsRef.current.set(originalUrl, freshUrl);
          source.dataset.originalUrl = originalUrl;
          source.src = freshUrl;

          // Reload the parent media element
          const media = source.parentElement as
            | HTMLVideoElement
            | HTMLAudioElement;
          if (
            media &&
            (media instanceof HTMLVideoElement ||
              media instanceof HTMLAudioElement)
          ) {
            media.load();
          }
        }
      } catch (error) {
        console.error("[ATTACHMENT_URLS] Error refreshing source URL:", error);
      }
    };

    const handleLinkClick = async (event: MouseEvent) => {
      // Check if the clicked element or its parent is an attachment link
      let link = event.target as HTMLElement;
      if (!link.classList.contains("attachment-link")) {
        link = link.closest(".attachment-link") as HTMLElement;
      }
      if (!link) return;

      // Get the href to check if this is a presigned URL that might be expired
      const href =
        (link as HTMLAnchorElement).href || link.getAttribute("href");
      if (!href || !isR2Url(href)) {
        // Not our storage, let it work normally
        return;
      }

      // Prevent default navigation
      event.preventDefault();
      event.stopPropagation();

      // Get SGID from the link or its parent figure
      const sgid = extractSgid(link);

      // If no SGID, extract blob key from URL
      let blobKey: string | null = null;
      if (!sgid) {
        blobKey = extractBlobKeyFromUrl(href, organizationId);
        if (!blobKey) {
          console.warn(
            "[ATTACHMENT_URLS] Could not extract blob key from URL, trying original URL"
          );
          // Fallback: try to open the original URL
          window.open(href, "_blank");
          return;
        }
      }

      // Show loading state
      const originalOpacity = link.style.opacity;
      link.style.opacity = "0.6";
      link.style.pointerEvents = "none";

      try {
        const freshUrl = await refreshPresignedUrl({
          organizationId,
          sgid: sgid || undefined,
          blobKey: blobKey || undefined,
          currentUrl: href,
        });

        if (freshUrl) {
          // Open the URL (cookie refreshed; URL is static/cacheable)
          window.open(freshUrl, "_blank");
        } else {
          throw new Error("Failed to get download URL");
        }
      } catch (error) {
        console.error("[ATTACHMENT_URLS] Error fetching fresh URL:", error);
        // Fallback: try to open the original URL
        window.open(href, "_blank");
      } finally {
        // Restore link state
        link.style.opacity = originalOpacity;
        link.style.pointerEvents = "";
      }
    };

    // Set up event listeners using event delegation
    container.addEventListener("error", handleImageError, true);
    container.addEventListener("error", handleVideoError, true);
    container.addEventListener("error", handleAudioError, true);
    container.addEventListener("error", handleSourceError, true);
    container.addEventListener("click", handleLinkClick, true);

    return () => {
      container.removeEventListener("error", handleImageError, true);
      container.removeEventListener("error", handleVideoError, true);
      container.removeEventListener("error", handleAudioError, true);
      container.removeEventListener("error", handleSourceError, true);
      container.removeEventListener("click", handleLinkClick, true);
    };
  }, [messageId, organizationId, messageContentRef]);
}
