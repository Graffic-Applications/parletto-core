/**
 * Every API request names the tab's own organization, from its URL, so
 * another tab switching the shared session doesn't move it (PCORE-610).
 * A channel 404 that names the channel's own organization is followed.
 */
import api, { ApiError } from "@/lib/api";
import { channelRedirectPath } from "@/lib/utils/channelAccess";
import {
  ORGANIZATION_HEADER,
  tabOrganizationId,
} from "@/lib/utils/tabOrganization";

const sentHeaders = () =>
  (global.fetch as jest.Mock).mock.calls[0][1].headers as Record<
    string,
    string
  >;

describe("tab organization header", () => {
  beforeEach(() => {
    global.fetch = jest.fn().mockResolvedValue({
      status: 200,
      ok: true,
      headers: new Headers({ "content-type": "application/json" }),
      json: () => Promise.resolve({}),
    });
  });

  afterEach(() => window.history.replaceState(null, "", "/"));

  it("sends the organization in the tab's URL", async () => {
    window.history.replaceState(null, "", "/organizations/3/channels/12");

    await api.get("/api/v1/channels/12");

    expect(sentHeaders()[ORGANIZATION_HEADER]).toBe("3");
  });

  it("sends none outside an organization's pages", async () => {
    window.history.replaceState(null, "", "/settings");

    await api.get("/api/v1/users/current");

    expect(sentHeaders()).not.toHaveProperty(ORGANIZATION_HEADER);
  });

  it("reads only a whole /organizations/:id segment", () => {
    expect(tabOrganizationId("/organizations/15")).toBe("15");
    expect(tabOrganizationId("/organizations/15/people")).toBe("15");
    expect(tabOrganizationId("/organizations/15x")).toBeNull();
    expect(tabOrganizationId("/onboarding/organizations")).toBeNull();
  });
});

describe("channelRedirectPath", () => {
  it("is the channel's page a 404 names", () => {
    const error = new ApiError("Resource not found", 404, {
      redirect_path: "/organizations/3/channels/12",
    });
    expect(channelRedirectPath(error)).toBe("/organizations/3/channels/12");
  });

  it("is null for a plain 404, other errors and other paths", () => {
    expect(channelRedirectPath(new ApiError("x", 404, {}))).toBeNull();
    expect(
      channelRedirectPath(
        new ApiError("x", 403, { redirect_path: "/organizations/3/channels/1" })
      )
    ).toBeNull();
    expect(
      channelRedirectPath(
        new ApiError("x", 404, { redirect_path: "https://evil.example/" })
      )
    ).toBeNull();
  });
});
