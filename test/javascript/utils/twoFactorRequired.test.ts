/**
 * PCORE-276: a 403 with the code two_factor_required opens the
 * organization's two-factor setup page, coming back afterwards.
 */
import {
  safeReturnTo,
  twoFactorSetupUrl,
} from "../../../app/javascript/react/lib/utils/twoFactorRequired";

describe("safeReturnTo", () => {
  it("keeps paths on this site only", () => {
    expect(safeReturnTo("/organizations/1/channels/2?x=1")).toBe("/organizations/1/channels/2?x=1");
    expect(safeReturnTo("//evil.example/")).toBeNull();
    expect(safeReturnTo("/\\evil.example")).toBeNull();
    expect(safeReturnTo("https://evil.example/")).toBeNull();
    expect(safeReturnTo(null)).toBeNull();
  });
});

describe("twoFactorSetupUrl", () => {
  const setup = "/organizations/3/two-factor-required";

  it("opens the setup page from an organization page, returning to it", () => {
    expect(twoFactorSetupUrl(setup, "/organizations/3/channels/9", "?q=1")).toBe(
      "/organizations/3/two-factor-required?return_to=%2Forganizations%2F3%2Fchannels%2F9%3Fq%3D1"
    );
  });

  it("stays on the setup page itself and on pages outside an organization", () => {
    expect(twoFactorSetupUrl(setup, setup, "?return_to=%2F")).toBeNull();
    expect(twoFactorSetupUrl(setup, "/user/settings/about", "")).toBeNull();
  });
});
