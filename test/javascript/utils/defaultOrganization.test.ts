/**
 * PCORE-45: opening bare "/" should land in the current/last organization,
 * not always the first one.
 */
import { pickDefaultOrganization } from "../../../app/javascript/react/lib/utils/defaultOrganization";
import type { Organization } from "../../../app/javascript/react/types";

const org = (id: number): Organization => ({
  id,
  name: `Org ${id}`,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
});

describe("pickDefaultOrganization", () => {
  const organizations = [org(1), org(2)];

  it("prefers the current organization", () => {
    expect(pickDefaultOrganization(organizations, 2)).toBe(organizations[1]);
  });

  it("falls back to the first organization when there is no current one", () => {
    expect(pickDefaultOrganization(organizations, null)).toBe(organizations[0]);
    expect(pickDefaultOrganization(organizations, undefined)).toBe(
      organizations[0]
    );
  });

  it("falls back to the first organization when not a member of the current one", () => {
    expect(pickDefaultOrganization(organizations, 99)).toBe(organizations[0]);
  });

  it("returns undefined when there are no organizations", () => {
    expect(pickDefaultOrganization([], 1)).toBeUndefined();
  });
});
