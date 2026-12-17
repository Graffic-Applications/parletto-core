import {
  cacheOrganizations,
  cacheSidebar,
  cacheUser,
  clearAllOrganizationCaches,
  clearOrganizationCache,
  readCachedOrganizations,
  readCachedSidebar,
  readCachedUser,
} from "../../../app/javascript/react/lib/utils/organizationCache";
import type { Channel, Organization, User } from "../../../app/javascript/react/types";

const org = (id: number, name: string) =>
  ({ id, name, created_at: "", updated_at: "" }) as Organization;
const channel = (id: number) => ({ id, name: `c${id}` }) as Channel;

describe("organizationCache (PCORE-650)", () => {
  beforeEach(() => window.localStorage.clear());

  it("reads back the user's organizations and current organization", () => {
    cacheOrganizations(5, [org(1, "Alpha"), org(2, "Beta")], 2);

    expect(readCachedOrganizations(5)).toEqual({
      organizations: [org(1, "Alpha"), org(2, "Beta")],
      currentOrganizationId: 2,
    });
  });

  it("misses when nothing was cached or the value is broken", () => {
    expect(readCachedOrganizations(5)).toBeNull();
    window.localStorage.setItem("organizations:5", "{not json");
    expect(readCachedOrganizations(5)).toBeNull();
    expect(readCachedSidebar(5, 1, "channels")).toBeUndefined();
  });

  // PCORE-654
  it("keeps the user's own record under their id only", () => {
    cacheUser({ id: 5, name: "Ana" } as User);

    expect(readCachedUser(5)?.name).toBe("Ana");
    expect(readCachedUser(6)).toBeNull();

    cacheUser({ id: 6, name: "Bea" } as User);
    expect(readCachedUser(5)).toBeNull();

    clearOrganizationCache(6);
    expect(readCachedUser(6)).toBeNull();

    cacheUser({ id: 6, name: "Bea" } as User);
    clearAllOrganizationCaches();
    expect(readCachedUser(6)).toBeNull();
  });

  it("never gives one user's organizations or sidebar to another", () => {
    cacheOrganizations(5, [org(1, "Alpha")], 1);
    cacheSidebar(5, 1, "channels", [channel(10)]);

    expect(readCachedOrganizations(6)).toBeNull();
    expect(readCachedSidebar(6, 1, "channels")).toBeUndefined();
  });

  it("drops the previous user's entries when another user's are saved", () => {
    cacheOrganizations(5, [org(1, "Alpha")], 1);
    cacheSidebar(5, 1, "channels", [channel(10)]);

    cacheOrganizations(6, [org(2, "Beta")], 2);

    expect(window.localStorage.getItem("organizations:5")).toBeNull();
    expect(window.localStorage.getItem("sidebar:5:1:channels")).toBeNull();
    expect(readCachedOrganizations(6)?.organizations).toEqual([org(2, "Beta")]);
  });

  it("keys the sidebar by organization and kind", () => {
    cacheOrganizations(5, [org(1, "Alpha"), org(2, "Beta")], 1);
    cacheSidebar(5, 1, "channels", [channel(10)]);
    cacheSidebar(5, 1, "directMessages", [channel(11)]);
    cacheSidebar(5, 2, "channels", [channel(20)]);

    expect(readCachedSidebar(5, 1, "channels")).toEqual([channel(10)]);
    expect(readCachedSidebar(5, 1, "directMessages")).toEqual([channel(11)]);
    expect(readCachedSidebar(5, 2, "channels")).toEqual([channel(20)]);
  });

  it("drops the sidebar of an organization the user is no longer in", () => {
    cacheOrganizations(5, [org(1, "Alpha"), org(2, "Beta")], 1);
    cacheSidebar(5, 1, "channels", [channel(10)]);
    cacheSidebar(5, 2, "channels", [channel(20)]);

    cacheOrganizations(5, [org(1, "Alpha")], 1);

    expect(readCachedSidebar(5, 1, "channels")).toEqual([channel(10)]);
    expect(readCachedSidebar(5, 2, "channels")).toBeUndefined();
  });

  it("clears only the user's entries on sign-out, and leaves drafts alone", () => {
    cacheOrganizations(5, [org(1, "Alpha")], 1);
    cacheSidebar(5, 1, "channels", [channel(10)]);
    window.localStorage.setItem("draft:5:1:channel:10", "<div>hi</div>");

    clearOrganizationCache(5);

    expect(readCachedOrganizations(5)).toBeNull();
    expect(readCachedSidebar(5, 1, "channels")).toBeUndefined();
    expect(window.localStorage.getItem("draft:5:1:channel:10")).not.toBeNull();
  });

  it("clears every user's entries when nobody is signed in", () => {
    window.localStorage.setItem("organizations:5", "{}");
    window.localStorage.setItem("sidebar:6:1:channels", "[]");

    clearAllOrganizationCaches();

    expect(window.localStorage.length).toBe(0);
  });
});
