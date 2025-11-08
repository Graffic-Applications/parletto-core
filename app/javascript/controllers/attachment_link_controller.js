import { Controller } from "@hotwired/stimulus";
import { getCSRFToken } from "utils/csrf_token";

/**
 * Controller to handle clicks on attachment links and generate fresh presigned URLs.
 * This prevents expired URL errors when clicking on old attachments.
 */
export default class extends Controller {
  static values = {
    organizationId: Number,
  };

  connect() {
    // Use event delegation to handle clicks on attachment links
    // This works for dynamically added content (like messages loaded via Turbo)
    this.element.addEventListener("click", this.handleClick.bind(this), true);
  }

  disconnect() {
    this.element.removeEventListener("click", this.handleClick.bind(this), true);
  }

  async handleClick(event) {
    // Check if the clicked element or its parent is an attachment link
    // For images, the img tag itself might be clicked
    let link = event.target;
    if (!link.classList.contains("attachment-link")) {
      link = event.target.closest(".attachment-link");
    }
    if (!link) return;

    // Get the href to check if this is a presigned URL that might be expired
    const href = link.href || link.getAttribute("href");
    if (!href) return;

    // Check if this is a Cloudflare R2 URL (our storage)
    const isR2Url = href.includes("r2.cloudflarestorage.com") || href.includes("cloudflarestorage.com");
    if (!isR2Url) {
      // Not our storage, let it work normally
      return;
    }

    // Prevent default navigation
    event.preventDefault();
    event.stopPropagation();

    // Get organization ID
    const organizationId = this.getOrganizationId();
    if (!organizationId) {
      console.error("[ATTACHMENT_LINK] No organization ID found");
      // Fallback: try to open the original URL
      window.open(href, "_blank");
      return;
    }

    // Try to get SGID first (for new attachments)
    const sgid = link.dataset.sgid || link.closest("[data-attachment-sgid]")?.dataset.attachmentSgid;
    
    // If no SGID, extract blob key from URL (for old attachments)
    let blobKey = null;
    if (!sgid) {
      blobKey = this.extractBlobKeyFromUrl(href, organizationId);
      if (!blobKey) {
        console.warn("[ATTACHMENT_LINK] Could not extract blob key from URL, trying original URL");
        // Fallback: try to open the original URL
        window.open(href, "_blank");
        return;
      }
    }

    // Show loading state
    link.style.opacity = "0.6";
    link.style.pointerEvents = "none";

    try {
      // Build query params
      const params = new URLSearchParams();
      if (sgid) {
        params.append("sgid", sgid);
      } else if (blobKey) {
        params.append("key", blobKey);
      }

      // Fetch fresh presigned URL
      const response = await fetch(
        `/organizations/${organizationId}/files/download?${params.toString()}`,
        {
          method: "GET",
          headers: {
            Accept: "application/json",
            "X-Requested-With": "XMLHttpRequest",
            "X-CSRF-Token": getCSRFToken(),
          },
        }
      );

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.errors || `HTTP error! status: ${response.status}`);
      }

      const data = await response.json();
      if (data.success && data.url) {
        // Open the fresh URL in a new tab
        window.open(data.url, "_blank");
      } else {
        throw new Error("Failed to get download URL");
      }
    } catch (error) {
      console.error("[ATTACHMENT_LINK] Error fetching fresh URL:", error);
      // Fallback: try to open the original URL
      window.open(href, "_blank");
    } finally {
      // Restore link state
      link.style.opacity = "";
      link.style.pointerEvents = "";
    }
  }

  extractBlobKeyFromUrl(url, organizationId) {
    try {
      // Parse the URL
      const urlObj = new URL(url);
      
      // Extract the path (e.g., "/dev-organizations/6/files/RWbpl0PO81rwpuGUctB1IX6KnXpY.pdf")
      const path = urlObj.pathname;
      
      // Match pattern: /{prefix}-organizations/{org_id}/files/{filename}
      // or just /{org_id}/files/{filename}
      const match = path.match(/(?:^|\/)(?:\w+-)?organizations\/(\d+)\/files\/(.+)$/) ||
                    path.match(/\/(\d+)\/files\/(.+)$/);
      
      if (match) {
        const orgId = match[1];
        const filename = match[2];
        
        // Verify it matches the current organization
        if (parseInt(orgId, 10) === organizationId) {
          // Return the blob key in format: {org_id}/files/{filename}
          return `${orgId}/files/${filename}`;
        }
      }
      
      return null;
    } catch (error) {
      console.error("[ATTACHMENT_LINK] Error extracting blob key:", error);
      return null;
    }
  }

  getOrganizationId() {
    // First, try to get from controller value
    if (this.hasOrganizationIdValue) {
      return this.organizationIdValue;
    }

    // Try to find organization ID from a data attribute on the page
    const orgElement = document.querySelector("[data-organization-id]");
    if (orgElement) {
      const orgId = parseInt(orgElement.dataset.organizationId, 10);
      if (!isNaN(orgId)) {
        return orgId;
      }
    }

    // Try to extract from URL (e.g., /organizations/:id/...)
    const urlMatch = window.location.pathname.match(/\/organizations\/(\d+)/);
    if (urlMatch) {
      return parseInt(urlMatch[1], 10);
    }

    // Try to get from channel's organization (if we're on a channel page)
    // Channels belong to organizations, but we'd need to fetch this from the server
    // For now, return null and let the fallback handle it
    return null;
  }
}

