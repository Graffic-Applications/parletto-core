/**
 * Shared utility for retrieving CSRF token from the page meta tag.
 * This token is required for all non-GET requests to Rails controllers.
 *
 * @returns {string} The CSRF token value, or empty string if not found
 */
export function getCSRFToken() {
  const token = document.querySelector('meta[name="csrf-token"]');
  return token ? token.getAttribute("content") : "";
}
