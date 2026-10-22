import type { Organization } from "../../types";

/**
 * Pick the organization to open when the URL doesn't name a valid one:
 * the session's current organization (which the server falls back to the
 * user's last organization) if the user is still a member, else the first.
 */
export const pickDefaultOrganization = (
  organizations: Organization[],
  currentOrganizationId: number | null | undefined
): Organization | undefined =>
  organizations.find((o) => o.id === currentOrganizationId) ??
  organizations[0];
