/**
 * The organization a tab is in comes from its own URL
 * (/organizations/:id/...), not the session cookie every tab of the browser
 * shares. Requests send it in this header so switching organizations in one
 * tab doesn't move the others' requests to it (PCORE-610). The server ignores
 * it for an organization the user isn't in and falls back to the session.
 */
export const ORGANIZATION_HEADER = "X-Parletto-Organization-Id";

export function tabOrganizationId(
  pathname: string = window.location.pathname
): string | null {
  const match = /^\/organizations\/(\d+)(?:\/|$)/.exec(pathname);
  return match ? match[1] : null;
}

export function organizationHeaders(): Record<string, string> {
  const id = tabOrganizationId();
  return id ? { [ORGANIZATION_HEADER]: id } : {};
}
