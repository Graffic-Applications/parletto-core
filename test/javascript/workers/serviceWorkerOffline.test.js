/**
 * @jest-environment node
 */
// public/service-worker.js opening the app offline (PCORE-879), run in a
// fake worker scope with a fake Cache Storage: pages and bundles come from
// the network, the last signed-in app page and the bundles are kept, and
// they answer only when the network fails. A signed-out page drops them.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";

const ORIGIN = "https://app.example.com";
const SOURCE = readFileSync(join(__dirname, "../../../public/service-worker.js"), "utf8");
const CACHE = "parletto-offline-v1";

const keyOf = (request) =>
  typeof request === "string" ? new URL(request, ORIGIN).href : request.url;

function fakeCaches() {
  const stores = new Map();
  const open = async (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const store = stores.get(name);
    return {
      put: async (request, response) => {
        store.delete(keyOf(request));
        store.set(keyOf(request), await response.text().then((body) => ({ body, response })));
      },
      match: async (request) => {
        const entry = store.get(keyOf(request));
        return entry && new Response(entry.body, { status: entry.response.status, headers: entry.response.headers });
      },
      keys: async () => [...store.keys()].map((url) => ({ url })),
      delete: async (request) => store.delete(keyOf(request)),
    };
  };
  return {
    stores,
    api: {
      open,
      match: async (request, { cacheName }) =>
        stores.has(cacheName) ? (await open(cacheName)).match(request) : undefined,
      delete: async (name) => stores.delete(name),
      keys: async () => [...stores.keys()],
    },
  };
}

function loadWorker(fetchImpl) {
  const listeners = {};
  const caches = fakeCaches();
  // Same-origin answers, as a browser's fetch types them
  const basic = (response) => {
    const clone = response.clone.bind(response);
    Object.defineProperty(response, "type", { value: "basic" });
    response.clone = () => basic(clone());
    return response;
  };
  const fetch = jest.fn(async (...args) => basic(await fetchImpl(...args)));
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (type, listener) => {
      listeners[type] = listener;
    },
    skipWaiting: jest.fn(),
    clients: { claim: jest.fn() },
  };
  vm.runInNewContext(SOURCE, {
    self,
    fetch,
    URL,
    Response,
    Headers,
    caches: caches.api,
    console,
  });

  // A GET as the browser hands it over: the answer, or null when the worker
  // leaves it to the network
  const request = async (path, mode = "cors") => {
    const pending = [];
    let answer = null;
    listeners.fetch({
      request: { url: `${ORIGIN}${path}`, method: "GET", mode },
      respondWith: (promise) => {
        answer = promise;
      },
      waitUntil: (promise) => pending.push(promise),
    });
    if (!answer) return null;
    const response = await answer.catch((error) => error);
    await Promise.all(pending);
    return response;
  };

  // The page asking it to keep the app (offlineShell.ts)
  const message = async (data) => {
    const pending = [];
    listeners.message({ data, waitUntil: (promise) => pending.push(promise) });
    await Promise.all(pending);
  };

  return { fetch, caches, request, message };
}

const appPage = (text = "app", { notice = "", encoding } = {}) =>
  new Response(
    `<html><body data-logged-in="true" data-toast-notice-value="${notice}" data-toast-alert-value="">${text}</body></html>`,
    {
      status: 200,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        ...(encoding && { "Content-Encoding": encoding }),
      },
    }
  );

const offline = () => Promise.reject(new TypeError("Failed to fetch"));

describe("service worker opening offline", () => {
  it("answers pages from the network and keeps the signed-in app page", async () => {
    const worker = loadWorker(async () => appPage("live", { encoding: "gzip" }));

    const response = await worker.request("/organizations/1/channels/2", "navigate");

    expect(await response.text()).toContain("live");
    const kept = await worker.caches.api.match("/__offline/shell", { cacheName: CACHE });
    expect(await kept.text()).toContain("live");
    // Kept decoded
    expect(kept.headers.get("Content-Encoding")).toBeNull();
  });

  it("answers a page from the one kept when the network fails", async () => {
    let network = async () => appPage("kept");
    const worker = loadWorker((...args) => network(...args));
    await worker.request("/organizations/1/channels/2", "navigate");

    network = offline;
    const response = await worker.request("/organizations/1/channels/3", "navigate");

    expect(response.status).toBe(200);
    expect(await response.text()).toContain("kept");
  });

  it("fails as before with nothing kept", async () => {
    const worker = loadWorker(offline);

    const response = await worker.request("/", "navigate");

    expect(response).toBeInstanceOf(TypeError);
  });

  it("keeps no page with a flash message, nor a page that isn't the app", async () => {
    const worker = loadWorker(async (request) =>
      request.url.endsWith("/notice")
        ? appPage("notice", { notice: "Saved" })
        : new Response("<html>plain</html>", { headers: { "Content-Type": "text/html" } })
    );

    await worker.request("/notice", "navigate");
    await worker.request("/plain", "navigate");

    expect(worker.caches.stores.get(CACHE)?.size ?? 0).toBe(0);
  });

  it("drops what it kept when a page is served signed out", async () => {
    let network = async () => appPage("kept");
    const worker = loadWorker((...args) => network(...args));
    await worker.request("/", "navigate");
    await worker.request("/vite/assets/react-abc.js");
    expect(worker.caches.stores.has(CACHE)).toBe(true);

    network = async () =>
      new Response('<body data-logged-in="false">', { headers: { "Content-Type": "text/html" } });
    await worker.request("/login", "navigate");

    expect(worker.caches.stores.has(CACHE)).toBe(false);
  });

  it("keeps the app's bundles and answers them offline", async () => {
    let network = async () => new Response("bundle", { headers: { "Content-Type": "text/javascript" } });
    const worker = loadWorker((...args) => network(...args));
    await worker.request("/vite/assets/react-abc.js");
    await worker.request("/assets/tailwind-123.css");

    network = offline;

    expect(await (await worker.request("/vite/assets/react-abc.js")).text()).toBe("bundle");
    expect(await (await worker.request("/assets/tailwind-123.css")).text()).toBe("bundle");
  });

  it("leaves the API and other requests to the network", async () => {
    const worker = loadWorker(async () => new Response("{}"));

    expect(await worker.request("/api/v1/channels")).toBeNull();
    expect(await worker.request("/rails/active_storage/blobs/1")).toBeNull();
    expect(worker.fetch).not.toHaveBeenCalled();
  });

  describe("asked by a page it didn't serve (PCORE-892)", () => {
    const keepIt = (assets) => ({ type: "keep-offline-shell", assets });
    const urlOf = (input) => (typeof input === "string" ? input : input.url);

    it("keeps the signed-in app page and the bundles the page loaded", async () => {
      const worker = loadWorker(async (input) =>
        urlOf(input) === `${ORIGIN}/`
          ? appPage("shell")
          : new Response(`bundle ${urlOf(input)}`, { headers: { "Content-Type": "text/javascript" } })
      );

      await worker.message(
        keepIt([
          `${ORIGIN}/vite/assets/react-abc.js`,
          "/assets/tailwind-123.css",
          "https://cdn.example.com/vite/assets/other.js",
          `${ORIGIN}/api/v1/channels`,
        ])
      );

      const fetched = worker.fetch.mock.calls.map(([input]) => urlOf(input));
      expect(fetched).toEqual([
        `${ORIGIN}/`,
        `${ORIGIN}/vite/assets/react-abc.js`,
        `${ORIGIN}/assets/tailwind-123.css`,
      ]);
      const kept = [...worker.caches.stores.get(CACHE).keys()];
      expect(kept).toEqual([
        `${ORIGIN}/__offline/shell`,
        `${ORIGIN}/vite/assets/react-abc.js`,
        `${ORIGIN}/assets/tailwind-123.css`,
      ]);
    });

    it("keeps nothing when the page comes back signed out", async () => {
      const worker = loadWorker(async () =>
        new Response('<body data-logged-in="false">', { headers: { "Content-Type": "text/html" } })
      );

      await worker.message(keepIt([`${ORIGIN}/vite/assets/react-abc.js`]));

      expect(worker.fetch).toHaveBeenCalledTimes(1);
      expect(worker.caches.stores.has(CACHE)).toBe(false);
    });

    it("ignores other messages and survives the network failing", async () => {
      const worker = loadWorker(offline);

      await worker.message({ type: "something-else" });
      expect(worker.fetch).not.toHaveBeenCalled();

      await expect(worker.message(keepIt([]))).resolves.toBeUndefined();
      expect(worker.caches.stores.has(CACHE)).toBe(false);
    });
  });
});
