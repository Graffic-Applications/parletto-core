/**
 * The "Share to…" screen uploads what the service worker kept (PCORE-688)
 * through the composer's upload, with its limits and error for each file
 * left out.
 */
import { MAX_ATTACHMENT_SIZE } from "../../../app/javascript/react/lib/utils/attachmentLimits";

const mockPost = jest.fn();
jest.mock("../../../app/javascript/react/lib/api", () => {
  const actual = jest.requireActual("../../../app/javascript/react/lib/api");
  return {
    __esModule: true,
    ApiError: actual.ApiError,
    default: { post: (...args: unknown[]) => mockPost(...args) },
  };
});

import { ApiError } from "../../../app/javascript/react/lib/api";
import { uploadShareStash } from "../../../app/javascript/react/lib/utils/shareStash";

type Entry = { json?: () => Promise<unknown>; blob?: () => Promise<Blob> };

// Cache Storage as the service worker leaves it
const installCaches = (
  meta: unknown,
  bodies: Record<string, string> = {}
) => {
  const entries = new Map<string, Entry>();
  entries.set("/__share/meta", { json: async () => meta });
  Object.entries(bodies).forEach(([key, body]) =>
    entries.set(key, { blob: async () => new Blob([body]) })
  );
  let present = true;
  const caches = {
    has: jest.fn(async () => present),
    open: jest.fn(async () => ({ match: async (key: string) => entries.get(key) })),
    delete: jest.fn(async () => {
      present = false;
      return true;
    }),
  };
  Object.defineProperty(window, "caches", { value: caches, configurable: true });
  return caches;
};

const uploaded = (id: number, filename: string) => ({
  success: true,
  blob_id: id,
  sgid: `sgid-${id}`,
  filename,
  url: `https://cdn.example/${filename}`,
  content_type: "image/png",
  byte_size: 3,
});

describe("uploadShareStash", () => {
  beforeEach(() => mockPost.mockReset());

  it("is null without a share", async () => {
    Object.defineProperty(window, "caches", {
      value: { has: async () => false },
      configurable: true,
    });
    const onUploading = jest.fn();
    expect(await uploadShareStash(7, onUploading)).toBeNull();
    expect(onUploading).not.toHaveBeenCalled();
    expect(mockPost).not.toHaveBeenCalled();
  });

  it("uploads each file to the organization's composer upload and forgets the share", async () => {
    const caches = installCaches(
      {
        title: null,
        text: "Look",
        url: "https://example.com",
        files: [{ name: "beach.png", type: "image/png", size: 3, key: "/__share/files/0" }],
      },
      { "/__share/files/0": "png" }
    );
    mockPost.mockResolvedValueOnce(uploaded(11, "beach.png"));
    const onUploading = jest.fn();

    const items = await uploadShareStash(7, onUploading);

    expect(onUploading).toHaveBeenCalled();
    expect(mockPost).toHaveBeenCalledTimes(1);
    const [endpoint, body] = mockPost.mock.calls[0];
    expect(endpoint).toBe("/organizations/7/files");
    const file = (body as FormData).get("file") as File;
    expect(file.name).toBe("beach.png");
    expect(file.type).toBe("image/png");
    // For the server's upload policy
    expect((body as FormData).get("kind")).toBe("share");

    expect(items).toEqual({
      organization_id: 7,
      title: null,
      text: "Look",
      url: "https://example.com",
      files: [
        {
          blob_id: 11,
          sgid: "sgid-11",
          filename: "beach.png",
          url: "https://cdn.example/beach.png",
          content_type: "image/png",
          byte_size: 3,
        },
      ],
      errors: [],
    });
    expect(caches.delete).toHaveBeenCalledWith("parletto-share");
  });

  it("names files over 50 MB and past the tenth, and failed uploads", async () => {
    const files = Array.from({ length: 12 }, (_, i) => ({
      name: `f${i}.png`,
      type: "image/png",
      size: 3,
      key: i < 10 ? `/__share/files/${i}` : null,
    }));
    files[1] = { ...files[1], size: MAX_ATTACHMENT_SIZE + 1, key: null };
    const bodies = Object.fromEntries(
      files.filter((f) => f.key).map((f) => [f.key!, "png"])
    );
    installCaches({ title: null, text: null, url: null, files }, bodies);
    mockPost.mockImplementation(async (_endpoint: string, body: FormData) => {
      const name = (body.get("file") as File).name;
      if (name === "f2.png") {
        throw new ApiError("x", 422, { errors: "Failed to upload file: disk full" });
      }
      return uploaded(Number(name.slice(1, -4)), name);
    });

    const items = (await uploadShareStash(7))!;

    expect(items.files.map((f) => f.filename)).toEqual([
      "f0.png",
      "f3.png",
      "f4.png",
      "f5.png",
      "f6.png",
      "f7.png",
      "f8.png",
      "f9.png",
    ]);
    expect(items.errors).toEqual([
      "You can share up to 10 files at once. The first 10 were kept.",
      "f1.png: File size must be less than 50MB",
      "f2.png: Failed to upload file: disk full",
    ]);
  });

  it("uploads once when the screen mounts twice", async () => {
    installCaches(
      {
        title: null,
        text: null,
        url: null,
        files: [{ name: "a.png", type: "image/png", size: 3, key: "/__share/files/0" }],
      },
      { "/__share/files/0": "png" }
    );
    mockPost.mockResolvedValue(uploaded(1, "a.png"));

    const [first, second] = await Promise.all([uploadShareStash(7), uploadShareStash(7)]);

    expect(mockPost).toHaveBeenCalledTimes(1);
    expect(second).toBe(first);
    expect(await uploadShareStash(7)).toBeNull();
  });
});

// The Android app (PCORE-691) serves what another app shared at
// /__native-share/ on the server's origin (NativeShare.java)
describe("uploadShareStash in the Android app", () => {
  const originalFetch = global.fetch;
  let userAgent: jest.SpyInstance;

  type Reply = { status: number; type?: string; body?: unknown };
  const reply = ({ status, type = "text/plain", body }: Reply) => ({
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name: string) => (name === "Content-Type" ? type : null) },
    json: async () => body,
    blob: async () => new Blob([String(body)]),
  });

  // The app's share, or none (null: the server's 404 for an older build or iOS)
  const installNativeShare = (
    meta: unknown | null,
    bodies: Record<string, string> = {}
  ) => {
    let present = meta !== null;
    const fetchMock = jest.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "DELETE" && url === "/__native-share") {
        present = false;
        return reply({ status: 204 });
      }
      if (!present) return reply({ status: 404, type: "text/html" });
      if (url === "/__native-share/meta") {
        return reply({ status: 200, type: "application/json", body: meta });
      }
      if (url in bodies) return reply({ status: 200, type: "image/png", body: bodies[url] });
      return reply({ status: 404 });
    });
    global.fetch = fetchMock as unknown as typeof fetch;
    return fetchMock;
  };

  beforeEach(() => {
    mockPost.mockReset();
    userAgent = jest
      .spyOn(window.navigator, "userAgent", "get")
      .mockReturnValue("Mozilla/5.0 (Linux; Android 16) Chrome/144 ParlettoApp/1.4.0");
  });

  afterEach(() => {
    userAgent.mockRestore();
    global.fetch = originalFetch;
  });

  it("uploads the app's share, streamed from its files, and tells the app to forget it", async () => {
    const caches = installCaches({ title: null, text: "from the service worker", url: null, files: [] });
    const fetchMock = installNativeShare(
      {
        title: "Holiday",
        text: "https://example.com/album",
        url: null,
        files: [{ name: "beach.png", type: "image/png", size: 3, key: "/__native-share/files/0" }],
      },
      { "/__native-share/files/0": "png" }
    );
    mockPost.mockResolvedValueOnce(uploaded(11, "beach.png"));
    const onUploading = jest.fn();

    const items = (await uploadShareStash(7, onUploading))!;

    expect(onUploading).toHaveBeenCalled();
    const [endpoint, body] = mockPost.mock.calls[0];
    expect(endpoint).toBe("/organizations/7/files");
    const file = (body as FormData).get("file") as File;
    expect(file.name).toBe("beach.png");
    expect(file.type).toBe("image/png");
    expect(items.title).toBe("Holiday");
    expect(items.text).toBe("https://example.com/album");
    expect(items.files.map((f) => f.filename)).toEqual(["beach.png"]);
    expect(items.errors).toEqual([]);

    expect(fetchMock).toHaveBeenCalledWith("/__native-share", { method: "DELETE" });
    // The service worker's share is left for the installed web app
    expect(caches.delete).not.toHaveBeenCalled();
    expect(await uploadShareStash(7)).toMatchObject({ text: "from the service worker" });
  });

  it("names the files the app refused: past the tenth, over 50 MB, or unreadable", async () => {
    installCaches({ title: null, text: null, url: null, files: [] });
    const files = Array.from({ length: 11 }, (_, i) => ({
      name: `f${i}.png`,
      type: "image/png",
      size: 3,
      key: i < 10 ? `/__native-share/files/${i}` : null,
    }));
    files[1] = { ...files[1], size: MAX_ATTACHMENT_SIZE + 1, key: null };
    const bodies = Object.fromEntries(
      files.filter((f) => f.key && f.name !== "f2.png").map((f) => [f.key!, "png"])
    );
    installNativeShare({ title: null, text: null, url: null, files }, bodies);
    mockPost.mockImplementation(async (_endpoint: string, body: FormData) => {
      const name = (body.get("file") as File).name;
      return uploaded(Number(name.slice(1, -4)), name);
    });

    const items = (await uploadShareStash(7))!;

    expect(items.files.map((f) => f.filename)).toEqual(
      ["f0.png", "f3.png", "f4.png", "f5.png", "f6.png", "f7.png", "f8.png", "f9.png"]
    );
    expect(items.errors).toEqual([
      "You can share up to 10 files at once. The first 10 were kept.",
      "f1.png: File size must be less than 50MB",
      "f2.png: Upload failed",
    ]);
  });

  it("reads only the app's own file URLs", async () => {
    installCaches({ title: null, text: null, url: null, files: [] });
    const fetchMock = installNativeShare({
      title: null,
      text: null,
      url: null,
      files: [{ name: "x.png", type: "image/png", size: 3, key: "https://evil.example/x" }],
    });

    const items = (await uploadShareStash(7))!;

    expect(fetchMock).not.toHaveBeenCalledWith("https://evil.example/x", expect.anything());
    expect(mockPost).not.toHaveBeenCalled();
    expect(items.errors).toEqual(["x.png: Upload failed"]);
  });

  it("falls back to the service worker's share when the app has none", async () => {
    installCaches({ title: null, text: "Look", url: null, files: [] });
    const fetchMock = installNativeShare(null);

    const items = await uploadShareStash(7);

    expect(fetchMock).toHaveBeenCalledWith("/__native-share/meta", expect.anything());
    expect(fetchMock).not.toHaveBeenCalledWith("/__native-share", { method: "DELETE" });
    expect(items).toMatchObject({ text: "Look" });
  });

  it("doesn't ask outside the app", async () => {
    userAgent.mockReturnValue("Mozilla/5.0 (Linux; Android 16) Chrome/144");
    installCaches({ title: null, text: "Look", url: null, files: [] });
    const fetchMock = installNativeShare({ title: null, text: "native", url: null, files: [] });

    expect(await uploadShareStash(7)).toMatchObject({ text: "Look" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
