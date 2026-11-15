/**
 * @jest-environment node
 */
import { createHmac } from "node:crypto";
import worker, { clearAccessCache } from "../../../workers/asset-auth/src/index.js";

const SECRET = "test-cookie-secret";
const APP_ORIGIN = "https://app.example.com";
const ORG_ID = 7;
const FILE_PATH = `/organizations/${ORG_ID}/files/abc123.png`;
const ICON_PATH = `/organizations/${ORG_ID}/icons/icon1`;

function toBase64Url(buffer) {
  return Buffer.from(buffer)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function assetToken({ userId = 1, orgIds = [ORG_ID], exp } = {}) {
  const payload = toBase64Url(
    JSON.stringify({
      alg: "HS256",
      user_id: userId,
      org_ids: orgIds,
      exp: exp ?? Math.floor(Date.now() / 1000) + 3600,
    })
  );
  const sig = toBase64Url(createHmac("sha256", SECRET).update(payload).digest());
  return `${payload}.${sig}`;
}

function fakeBucket(objects) {
  return {
    get: jest.fn(async (key) => {
      if (!(key in objects)) return null;
      return {
        body: objects[key],
        httpEtag: '"etag"',
        writeHttpMetadata: (headers) => headers.set("Content-Type", "image/png"),
      };
    }),
  };
}

// Rails answers 204 for these user ids and 404 for everyone else
function fakeApp(allowedUserIds, tokensByUser) {
  return jest.fn(async (url, init) => {
    const parsed = new URL(url);
    expect(parsed.origin + parsed.pathname).toBe(
      `${APP_ORIGIN}/api/v1/auth/asset_access`
    );
    const bearer = init.headers.Authorization.replace(/^Bearer /, "");
    const userId = Number(
      Object.keys(tokensByUser).find((id) => tokensByUser[id] === bearer)
    );
    return new Response(null, {
      status: allowedUserIds.includes(userId) ? 204 : 404,
    });
  });
}

function makeEnv(overrides = {}) {
  return {
    COOKIE_SECRET: SECRET,
    APP_ORIGIN,
    ORG_BUCKET: fakeBucket({
      [`${ORG_ID}/files/abc123.png`]: "file-bytes",
      [`${ORG_ID}/icons/icon1`]: "icon-bytes",
    }),
    USER_PHOTOS_BUCKET: fakeBucket({ "5/photos/me": "photo-bytes" }),
    ...overrides,
  };
}

function get(path, token) {
  return worker.fetch(
    new Request(`https://assets.example.com${path}`, {
      headers: token ? { Cookie: `parletto_assets=${token}` } : {},
    }),
    makeEnvForRequest,
    { waitUntil: () => {} }
  );
}

let makeEnvForRequest;
let edgeCache;

beforeEach(() => {
  clearAccessCache();
  edgeCache = new Map();
  global.caches = {
    default: {
      match: jest.fn(async (req) => edgeCache.get(req.url)?.clone()),
      put: jest.fn(async (req, res) => edgeCache.set(req.url, res)),
    },
  };
  makeEnvForRequest = makeEnv();
  jest.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
  delete global.fetch;
  delete global.caches;
});

describe("asset-auth worker: organization files", () => {
  const channelMember = assetToken({ userId: 1 });
  const orgMemberOutsideChannel = assetToken({ userId: 2 });
  const tokens = { 1: channelMember, 2: orgMemberOutsideChannel };

  test("a channel member gets the file", async () => {
    global.fetch = fakeApp([1], tokens);

    const response = await get(FILE_PATH, channelMember);

    expect(response.status).toBe(200);
    expect(await response.text()).toBe("file-bytes");
    const [url] = global.fetch.mock.calls[0];
    expect(new URL(url).searchParams.get("key")).toBe(
      `organizations/${ORG_ID}/files/abc123.png`
    );
  });

  test("an org member outside the private channel gets 404, even when the file is in the edge cache", async () => {
    global.fetch = fakeApp([1], tokens);

    expect((await get(FILE_PATH, channelMember)).status).toBe(200);
    expect(edgeCache.size).toBe(1);

    const response = await get(FILE_PATH, orgMemberOutsideChannel);
    expect(response.status).toBe(404);
    expect(await response.text()).toBe("Not Found");
  });

  test("answers, allowed or denied, are cached per user and key for at most 10 seconds", async () => {
    global.fetch = fakeApp([1], tokens);

    await get(FILE_PATH, channelMember);
    await get(FILE_PATH, channelMember);
    await get(FILE_PATH, orgMemberOutsideChannel);
    await get(FILE_PATH, orgMemberOutsideChannel);
    expect(global.fetch).toHaveBeenCalledTimes(2);

    const now = Date.now();
    jest.spyOn(Date, "now").mockReturnValue(now + 9 * 1000);
    await get(FILE_PATH, channelMember);
    await get(FILE_PATH, orgMemberOutsideChannel);
    expect(global.fetch).toHaveBeenCalledTimes(2);

    Date.now.mockReturnValue(now + 11 * 1000);
    await get(FILE_PATH, channelMember);
    await get(FILE_PATH, orgMemberOutsideChannel);
    expect(global.fetch).toHaveBeenCalledTimes(4);
  });

  test("fails closed when the app cannot answer", async () => {
    global.fetch = jest.fn(async () => {
      throw new Error("connection refused");
    });
    expect((await get(FILE_PATH, channelMember)).status).toBe(503);

    global.fetch = jest.fn(async () => new Response(null, { status: 500 }));
    expect((await get(FILE_PATH, channelMember)).status).toBe(503);
    expect(makeEnvForRequest.ORG_BUCKET.get).not.toHaveBeenCalled();
  });

  test("fails closed without APP_ORIGIN", async () => {
    global.fetch = jest.fn();
    makeEnvForRequest = makeEnv({ APP_ORIGIN: undefined });

    expect((await get(FILE_PATH, channelMember)).status).toBe(500);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test("users outside the organization get 403 without asking the app", async () => {
    global.fetch = jest.fn();

    const response = await get(FILE_PATH, assetToken({ userId: 3, orgIds: [99] }));

    expect(response.status).toBe(403);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test("no cookie, a forged cookie or an expired cookie is 401", async () => {
    global.fetch = jest.fn();

    expect((await get(FILE_PATH)).status).toBe(401);
    expect((await get(FILE_PATH, `${channelMember.split(".")[0]}.forged`)).status).toBe(401);
    expect(
      (await get(FILE_PATH, assetToken({ exp: Math.floor(Date.now() / 1000) - 10 }))).status
    ).toBe(401);
    expect(global.fetch).not.toHaveBeenCalled();
  });
});

describe("asset-auth worker: organization icons", () => {
  const member = assetToken({ userId: 1 });
  const removedMember = assetToken({ userId: 2 });
  const tokens = { 1: member, 2: removedMember };

  test("a current member gets the icon, checked with the app", async () => {
    global.fetch = fakeApp([1], tokens);

    const response = await get(ICON_PATH, member);

    expect(response.status).toBe(200);
    expect(await response.text()).toBe("icon-bytes");
    expect(global.fetch).toHaveBeenCalledTimes(1);
    const [url] = global.fetch.mock.calls[0];
    expect(new URL(url).searchParams.get("key")).toBe(
      `organizations/${ORG_ID}/icons/icon1`
    );
  });

  test("a removed member whose cookie still lists the organization gets 404, even when the icon is in the edge cache", async () => {
    global.fetch = fakeApp([1], tokens);

    expect((await get(ICON_PATH, member)).status).toBe(200);
    expect(edgeCache.size).toBe(1);

    const response = await get(ICON_PATH, removedMember);
    expect(response.status).toBe(404);
    expect(await response.text()).toBe("Not Found");
  });

  test("a member removed after an allowed answer loses the icon within 10 seconds", async () => {
    let stillMember = true;
    global.fetch = jest.fn(
      async () => new Response(null, { status: stillMember ? 204 : 404 })
    );

    expect((await get(ICON_PATH, member)).status).toBe(200);
    stillMember = false;

    const now = Date.now();
    jest.spyOn(Date, "now").mockReturnValue(now + 11 * 1000);
    expect((await get(ICON_PATH, member)).status).toBe(404);
  });

  test("fails closed when the app cannot answer", async () => {
    global.fetch = jest.fn(async () => new Response(null, { status: 500 }));

    expect((await get(ICON_PATH, member)).status).toBe(503);
    expect(makeEnvForRequest.ORG_BUCKET.get).not.toHaveBeenCalled();
  });

  test("users outside the organization get 403 without asking the app", async () => {
    global.fetch = jest.fn();

    const response = await get(ICON_PATH, assetToken({ userId: 3, orgIds: [99] }));

    expect(response.status).toBe(403);
    expect(global.fetch).not.toHaveBeenCalled();
  });
});

describe("asset-auth worker: user photos are unchanged", () => {
  test("user photos are served from the users bucket without asking the app", async () => {
    global.fetch = jest.fn();

    const response = await get("/users/5/photos/me", assetToken());

    expect(response.status).toBe(200);
    expect(await response.text()).toBe("photo-bytes");
    expect(makeEnvForRequest.USER_PHOTOS_BUCKET.get).toHaveBeenCalledWith("5/photos/me");
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
