/**
 * Utility functions for refreshing presigned URLs for attachments
 */

import { getCSRFToken } from "./csrf";

export interface RefreshUrlOptions {
  organizationId: number;
  sgid?: string;
  blobKey?: string;
  currentUrl?: string;
}

/**
 * Refresh access for an attachment URL.
 *
 * We no longer mint per-request presigned GET URLs (which breaks CDN caching).
 * Instead, we refresh a signed cookie and retry the same (static) URL.
 */
export async function refreshPresignedUrl(
  options: RefreshUrlOptions
): Promise<string | null> {
  const { organizationId, sgid, blobKey, currentUrl } = options;

  if (!sgid && !blobKey) {
    return null;
  }

  try {
    const response = await fetch("/api/v1/auth/asset_token", {
      method: "POST",
      headers: {
        Accept: "application/json",
        "X-Requested-With": "XMLHttpRequest",
        "X-CSRF-Token": getCSRFToken(),
        "Content-Type": "application/json",
      },
      credentials: "same-origin",
      body: JSON.stringify({ organizationId, sgid, blobKey }),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(
        errorData.errors || `HTTP error! status: ${response.status}`
      );
    }

    if (!currentUrl) return null;

    // Retry the same URL. If the browser cached a 401, add a one-time cache buster.
    const u = new URL(currentUrl, window.location.origin);
    u.searchParams.set("ac", String(Date.now()));
    return u.toString();
  } catch (error) {
    console.error("[ATTACHMENT_URLS] Error refreshing presigned URL:", error);
    return null;
  }
}

/**
 * Extract blob key from an asset URL.
 *
 * For CDN URLs, the path is the key (e.g. /3/files/abc.png).
 */
export function extractBlobKeyFromUrl(
  url: string,
  organizationId: number
): string | null {
  try {
    const urlObj = new URL(url);
    const path = urlObj.pathname;

    // Split path and remove empty parts
    const pathParts = path.split("/").filter((part) => part.length > 0);

    // Find the index where organization_id appears
    const orgIndex = pathParts.findIndex(
      (part) => part === String(organizationId)
    );
    if (orgIndex === -1) {
      return null;
    }

    // Reconstruct the key from organization_id onwards
    const keyParts = pathParts.slice(orgIndex);
    if (keyParts.length === 0) {
      return null;
    }

    return keyParts.join("/");
  } catch (error) {
    console.error("[ATTACHMENT_URLS] Error extracting blob key:", error);
    return null;
  }
}

/**
 * Check if a URL looks like a Parletto-hosted attachment URL we should
 * attempt to re-authorize (signed-cookie flow).
 */
export function isR2Url(url: string): boolean {
  try {
    const u = new URL(url, window.location.origin);
    const path = u.pathname;

    // Org-scoped file attachments: /:org_id/files/...
    if (/^\/\d+\/files\/.+/.test(path)) return true;

    // Public OK assets (still served via same CDN domain): org icons + user photos
    if (/^\/organizations\/\d+\/icons\/.+/.test(path)) return true;
    if (/^\/users\/\d+\/photos\/.+/.test(path)) return true;

    return false;
  } catch {
    return false;
  }
}
