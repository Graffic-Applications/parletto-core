/**
 * A write refused for its CSRF token (the page's token from a session the
 * Android app lost in a cold start, opened offline from the page the
 * service worker kept) is sent once more with the session's own token,
 * which then sits in the meta tag for every later write (PCORE-892).
 */
import api from "@/lib/api";

const json = (status: number, body: unknown) => ({
  status,
  ok: status >= 200 && status < 300,
  headers: new Headers({ "content-type": "application/json" }),
  json: () => Promise.resolve(body),
  clone() {
    return this;
  },
});

const csrfRefused = () =>
  json(422, {
    success: false,
    errors: ["Your session expired. Please try again."],
    code: "invalid_csrf_token",
  });

const sentToken = (call: unknown[]) =>
  ((call[1] as RequestInit).headers as Record<string, string>)["X-CSRF-Token"];

describe("api client CSRF retry", () => {
  let meta: HTMLMetaElement;

  beforeEach(() => {
    meta = document.createElement("meta");
    meta.name = "csrf-token";
    meta.content = "stale";
    document.head.appendChild(meta);
  });

  afterEach(() => meta.remove());

  it("gets the session's token and sends the write once more with it", async () => {
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce(csrfRefused())
      .mockResolvedValueOnce(json(200, { token: "fresh" }))
      .mockResolvedValueOnce(json(201, { message: { id: 1 } }));

    await expect(
      api.post("/api/v1/channels/5/messages", { content: "Hi" }, {
        headers: { "Idempotency-Key": "k1" },
      })
    ).resolves.toEqual({ message: { id: 1 } });

    const calls = (global.fetch as jest.Mock).mock.calls;
    expect(calls).toHaveLength(3);
    expect(sentToken(calls[0])).toBe("stale");
    expect(calls[1][0]).toBe("/api/v1/csrf_token");
    expect(calls[2][0]).toBe("/api/v1/channels/5/messages");
    expect(sentToken(calls[2])).toBe("fresh");
    // The same write: same key, same body
    expect((calls[2][1] as RequestInit).body).toBe((calls[0][1] as RequestInit).body);
    expect(
      ((calls[2][1] as RequestInit).headers as Record<string, string>)["Idempotency-Key"]
    ).toBe("k1");
    expect(meta.content).toBe("fresh");
  });

  it("tries once: a second refusal rejects", async () => {
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce(csrfRefused())
      .mockResolvedValueOnce(json(200, { token: "fresh" }))
      .mockResolvedValueOnce(csrfRefused());

    await expect(api.post("/api/v1/channels/5/pins", {})).rejects.toMatchObject({
      status: 422,
    });
    expect(global.fetch).toHaveBeenCalledTimes(3);
  });

  it("leaves other 422s alone", async () => {
    global.fetch = jest
      .fn()
      .mockResolvedValue(json(422, { success: false, errors: ["Name is taken"] }));

    await expect(api.post("/api/v1/channels", {})).rejects.toMatchObject({
      status: 422,
    });
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(meta.content).toBe("stale");
  });

  it("rejects as before when no token comes back", async () => {
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce(csrfRefused())
      .mockResolvedValueOnce(json(401, { errors: ["Please log in"] }));

    await expect(api.post("/api/v1/channels/5/pins", {})).rejects.toMatchObject({
      status: 422,
    });
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });
});
