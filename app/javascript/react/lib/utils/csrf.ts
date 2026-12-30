import { organizationHeaders } from "./tabOrganization";

/**
 * Retrieves the CSRF token from the page meta tag.
 * This token is required for all non-GET requests to Rails controllers.
 */
export function getCSRFToken(): string {
  const token = document.querySelector('meta[name="csrf-token"]');
  return token?.getAttribute("content") || "";
}

// The server's code for a write refused for its CSRF token
// (ErrorHandler#handle_invalid_authenticity_token)
export const INVALID_CSRF_TOKEN_CODE = "invalid_csrf_token";

let refreshing: Promise<boolean> | null = null;

/**
 * Asks the server for the session's token and puts it in the meta tag, for
 * a page whose token belongs to another session: the app opened offline
 * from the page the service worker kept, after the session cookie was gone
 * (PCORE-892). True when the tag holds a new token. Concurrent callers
 * share one request.
 */
export function refreshCSRFToken(): Promise<boolean> {
  refreshing ??= (async () => {
    try {
      const response = await fetch("/api/v1/csrf_token", {
        headers: { Accept: "application/json", ...organizationHeaders() },
        credentials: "same-origin",
      });
      if (!response.ok) return false;
      const { token } = (await response.json()) as { token?: unknown };
      if (typeof token !== "string" || token === "") return false;
      let meta = document.querySelector('meta[name="csrf-token"]');
      if (!meta) {
        meta = document.createElement("meta");
        meta.setAttribute("name", "csrf-token");
        document.head.appendChild(meta);
      }
      meta.setAttribute("content", token);
      return true;
    } catch {
      return false;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}
