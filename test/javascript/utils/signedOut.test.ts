/**
 * A device signed out elsewhere lands on the sign-in page with a
 * notice, once the server confirms the session is gone.
 */
import {
  SIGNED_OUT_PATH,
  confirmSignedOut,
  setSigningOut,
} from "../../../app/javascript/react/lib/utils/signedOut";
import { loadPage } from "../../../app/javascript/react/lib/utils/fullPageLoad";
import { clearUserDrafts } from "../../../app/javascript/react/lib/utils/drafts";
import {
  cacheOrganizations,
  readCachedOrganizations,
} from "../../../app/javascript/react/lib/utils/organizationCache";
import type { Organization } from "../../../app/javascript/react/types";

jest.mock("../../../app/javascript/react/lib/utils/fullPageLoad", () => ({
  loadPage: jest.fn(),
}));

jest.mock("../../../app/javascript/react/lib/utils/drafts", () => ({
  clearUserDrafts: jest.fn(),
}));

describe("confirmSignedOut", () => {
  const fetchMock = jest.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    (loadPage as jest.Mock).mockReset();
    (clearUserDrafts as jest.Mock).mockReset();
    global.fetch = fetchMock as unknown as typeof fetch;
    setSigningOut(false);
  });

  it("clears the user's drafts and goes to the sign-in page on a 401", async () => {
    fetchMock.mockResolvedValue({ status: 401 });
    cacheOrganizations(7, [{ id: 3, name: "Acme" } as Organization], 3);

    await expect(confirmSignedOut(7)).resolves.toBe(true);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/users/current",
      expect.objectContaining({ credentials: "same-origin" })
    );
    expect(clearUserDrafts).toHaveBeenCalledWith(7);
    // And what the device knew of their organizations (PCORE-650)
    expect(readCachedOrganizations(7)).toBeNull();
    expect(loadPage).toHaveBeenCalledWith(SIGNED_OUT_PATH);
    expect(SIGNED_OUT_PATH).toBe("/login?signed_out=1");
  });

  it("does nothing while the user is still signed in", async () => {
    fetchMock.mockResolvedValue({ status: 200 });

    await expect(confirmSignedOut(7)).resolves.toBe(false);

    expect(clearUserDrafts).not.toHaveBeenCalled();
    expect(loadPage).not.toHaveBeenCalled();
  });

  it("does nothing when the check itself fails (offline)", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));

    await expect(confirmSignedOut(7)).resolves.toBe(false);

    expect(loadPage).not.toHaveBeenCalled();
  });

  it("shares one check between calls made while it runs", async () => {
    fetchMock.mockResolvedValue({ status: 401 });

    await Promise.all([confirmSignedOut(7), confirmSignedOut(7)]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(loadPage).toHaveBeenCalledTimes(1);
  });

  // Logout and deleting the account close this device's own cable too; those
  // pages go to the sign-in page themselves, with their own notice
  it("leaves a device that is signing itself out alone", async () => {
    fetchMock.mockResolvedValue({ status: 401 });
    setSigningOut(true);

    await expect(confirmSignedOut(7)).resolves.toBe(false);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(loadPage).not.toHaveBeenCalled();
  });

  it("does not redirect when signing out starts during the check", async () => {
    let answer: (value: { status: number }) => void = () => {};
    fetchMock.mockReturnValue(new Promise((resolve) => (answer = resolve)));

    const check = confirmSignedOut(7);
    setSigningOut(true);
    answer({ status: 401 });

    await expect(check).resolves.toBe(false);
    expect(loadPage).not.toHaveBeenCalled();
  });
});
