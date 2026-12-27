/**
 * The organization this page put the shared session in: the one its load
 * did (the React layout says), until it switches the session itself. Another
 * tab that moved the session since keeps it (PCORE-820).
 */
import {
  organizationThisPageChose,
  organizationsService,
} from "@/lib/services/organizations";

describe("organizationThisPageChose", () => {
  beforeEach(() => {
    global.fetch = jest.fn().mockResolvedValue({
      status: 200,
      ok: true,
      headers: new Headers({ "content-type": "application/json" }),
      json: () => Promise.resolve({ success: true, last_channel_id: null }),
    });
  });

  afterEach(() => {
    delete document.body.dataset.sessionOrganizationId;
  });

  it("is none when the layout names none", () => {
    expect(organizationThisPageChose()).toBeNull();
  });

  it("is the one the page's load left the session in, then its own switch", async () => {
    document.body.dataset.sessionOrganizationId = "4";
    expect(organizationThisPageChose()).toBe(4);

    await organizationsService.switch(7);

    expect(organizationThisPageChose()).toBe(7);
  });
});
