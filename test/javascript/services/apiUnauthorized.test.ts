/**
 * PCORE-279: every 401 from the API client tells the app, which checks
 * whether this device was signed out elsewhere.
 */
import api from "@/lib/api";
import { UNAUTHORIZED_EVENT } from "@/lib/utils/signedOut";

const mockFetch = (status: number) => {
  global.fetch = jest.fn().mockResolvedValue({
    status,
    ok: status >= 200 && status < 300,
    headers: new Headers({ "content-type": "application/json" }),
    json: () => Promise.resolve({ errors: ["Please log in to access this page."] }),
  });
};

describe("api client 401", () => {
  const listener = jest.fn();

  beforeEach(() => {
    listener.mockReset();
    window.addEventListener(UNAUTHORIZED_EVENT, listener);
  });

  afterEach(() => window.removeEventListener(UNAUTHORIZED_EVENT, listener));

  it("fires the unauthorized event and still rejects", async () => {
    mockFetch(401);

    await expect(api.get("/api/v1/channels")).rejects.toMatchObject({ status: 401 });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("stays quiet on other errors", async () => {
    mockFetch(404);

    await expect(api.get("/api/v1/channels")).rejects.toMatchObject({ status: 404 });
    expect(listener).not.toHaveBeenCalled();
  });
});
