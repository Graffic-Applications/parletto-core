/**
 * Utility functions for refreshing presigned URLs for attachments
 */

export interface RefreshUrlOptions {
  organizationId: number;
  sgid?: string;
  blobKey?: string;
}

/**
 * Refresh a presigned URL for an attachment
 */
export async function refreshPresignedUrl(
  options: RefreshUrlOptions
): Promise<string | null> {
  const { organizationId, sgid, blobKey } = options;

  if (!sgid && !blobKey) {
    return null;
  }

  try {
    const params = new URLSearchParams();
    if (sgid) {
      params.append('sgid', sgid);
    } else if (blobKey) {
      params.append('key', blobKey);
    }

    const response = await fetch(
      `/organizations/${organizationId}/files/download?${params.toString()}`,
      {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
          'X-CSRF-Token': getCSRFToken(),
        },
        credentials: 'same-origin',
      }
    );

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(errorData.errors || `HTTP error! status: ${response.status}`);
    }

    const data = await response.json();
    if (data.success && data.url) {
      return data.url;
    }

    return null;
  } catch (error) {
    console.error('[ATTACHMENT_URLS] Error refreshing presigned URL:', error);
    return null;
  }
}

/**
 * Extract blob key from R2 URL
 * Matches the backend logic in messages_helper.rb
 */
export function extractBlobKeyFromUrl(url: string, organizationId: number): string | null {
  try {
    const urlObj = new URL(url);
    const path = urlObj.pathname;

    // Split path and remove empty parts
    const pathParts = path.split('/').filter((part) => part.length > 0);

    // Find the index where organization_id appears
    const orgIndex = pathParts.findIndex((part) => part === String(organizationId));
    if (orgIndex === -1) {
      return null;
    }

    // Reconstruct the key from organization_id onwards
    const keyParts = pathParts.slice(orgIndex);
    if (keyParts.length === 0) {
      return null;
    }

    return keyParts.join('/');
  } catch (error) {
    console.error('[ATTACHMENT_URLS] Error extracting blob key:', error);
    return null;
  }
}

/**
 * Check if a URL is a Cloudflare R2 URL
 */
export function isR2Url(url: string): boolean {
  return (
    url.includes('r2.cloudflarestorage.com') ||
    url.includes('cloudflarestorage.com')
  );
}

/**
 * Get CSRF token from meta tag
 */
function getCSRFToken(): string {
  const token = document.querySelector('meta[name="csrf-token"]');
  return token?.getAttribute('content') || '';
}

