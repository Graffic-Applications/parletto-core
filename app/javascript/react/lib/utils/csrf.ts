/**
 * Retrieves the CSRF token from the page meta tag.
 * This token is required for all non-GET requests to Rails controllers.
 */
export function getCSRFToken(): string {
  const token = document.querySelector('meta[name="csrf-token"]');
  return token?.getAttribute("content") || "";
}

