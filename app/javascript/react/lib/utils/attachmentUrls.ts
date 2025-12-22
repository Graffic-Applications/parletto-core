/**
 * Utility functions for attachment URLs
 */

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
