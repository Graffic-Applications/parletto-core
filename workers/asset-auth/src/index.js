function parseCookies(headerValue) {
  const cookies = {};
  if (!headerValue) return cookies;

  for (const part of headerValue.split(";")) {
    const [rawName, ...rawValParts] = part.trim().split("=");
    if (!rawName) continue;
    cookies[rawName] = rawValParts.join("=");
  }

  return cookies;
}

function base64UrlToBytes(b64url) {
  const b64 =
    b64url.replace(/-/g, "+").replace(/_/g, "/") +
    "===".slice((b64url.length + 3) % 4);
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function bytesToBase64Url(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i++)
    binary += String.fromCharCode(bytes[i]);
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

async function hmacSha256Base64Url(message, secret) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  return bytesToBase64Url(new Uint8Array(sig));
}

function isUserPhotoPath(pathname) {
  // User photos: /users/:id/photos/:suffix
  return /^\/users\/\d+\/photos\/.+/.test(pathname);
}

function isOrgFilePath(pathname) {
  // Org files: /organizations/:org_id/files/:suffix
  return /^\/organizations\/\d+\/files\/.+/.test(pathname);
}

function isOrgIconPath(pathname) {
  // Org icons: /organizations/:id/icons/:suffix
  return /^\/organizations\/\d+\/icons\/.+/.test(pathname);
}

function extractOrgIdFromPath(pathname) {
  // Message/file attachments: /organizations/:org_id/files/:suffix
  const files = pathname.match(/^\/organizations\/(\d+)\/files\//);
  if (files) return Number(files[1]);

  // Org icons: /organizations/:id/icons/:suffix
  const icons = pathname.match(/^\/organizations\/(\d+)\/icons\//);
  if (icons) return Number(icons[1]);

  return null;
}

// ─────────────────────────────────────────────────────────────────────────────
// CORS helpers
// ─────────────────────────────────────────────────────────────────────────────
function getCorsHeaders(request) {
  const origin = request.headers.get("Origin");
  return {
    "Access-Control-Allow-Origin": origin || "*",
    "Access-Control-Allow-Credentials": "true",
    "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
  };
}

function addCorsHeaders(response, request) {
  const corsHeaders = getCorsHeaders(request);
  const newHeaders = new Headers(response.headers);
  for (const [key, value] of Object.entries(corsHeaders)) {
    newHeaders.set(key, value);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: newHeaders,
  });
}

function handleOptions(request) {
  return new Response(null, {
    status: 204,
    headers: getCorsHeaders(request),
  });
}

function unauthorized(request, reason) {
  console.log(`[AUTH] Unauthorized: ${reason}`);
  return addCorsHeaders(new Response("Unauthorized", { status: 401 }), request);
}

function forbidden(request, reason) {
  console.log(`[AUTH] Forbidden: ${reason}`);
  return addCorsHeaders(new Response("Forbidden", { status: 403 }), request);
}

// Default cache TTL for assets (1 week)
const CACHE_TTL_SECONDS = 60 * 60 * 24 * 7;

// ─────────────────────────────────────────────────────────────────────────────
// Access check (organizations/:id/files/ and organizations/:id/icons/)
// ─────────────────────────────────────────────────────────────────────────────
// The cookie only lists the user's organizations when it was issued, and lasts
// a day, so someone removed from an organization would still pass it. A file
// embedded in a message also needs membership of that message's channel, which
// only the app knows. So the Worker asks GET <APP_ORIGIN>/api/v1/auth/asset_access
// (the same rule as /uploads). Answers, allowed or denied, are remembered per
// user + key for a few seconds, in this isolate only, so a page full of images
// doesn't hit the app per request.
const ACCESS_CACHE_TTL_MS = 10 * 1000;
const ACCESS_CACHE_MAX_ENTRIES = 5000;
const accessCache = new Map();

export function clearAccessCache() {
  accessCache.clear();
}

function cachedAccess(cacheKey) {
  const entry = accessCache.get(cacheKey);
  if (!entry) return null;
  if (entry.expiresAt < Date.now()) {
    accessCache.delete(cacheKey);
    return null;
  }
  return entry.allowed;
}

function rememberAccess(cacheKey, allowed) {
  if (accessCache.size >= ACCESS_CACHE_MAX_ENTRIES) {
    // Map keeps insertion order: drop the oldest entry
    accessCache.delete(accessCache.keys().next().value);
  }
  accessCache.set(cacheKey, {
    allowed,
    expiresAt: Date.now() + ACCESS_CACHE_TTL_MS,
  });
}

// Returns true (allowed), false (denied) or null (the app could not answer).
async function assetAccessAllowed(env, token, userId, key) {
  const cacheKey = `${userId}:${key}`;
  const cached = cachedAccess(cacheKey);
  if (cached !== null) return cached;

  const url = new URL("/api/v1/auth/asset_access", env.APP_ORIGIN);
  url.searchParams.set("key", key);

  let response;
  try {
    response = await fetch(url.toString(), {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
    });
  } catch (error) {
    console.log(`[ACCESS] App request failed: ${error}`);
    return null;
  }

  // 204: allowed. 404: not a member (or no such file). Anything else is an
  // error and is not cached.
  if (response.status === 204) {
    rememberAccess(cacheKey, true);
    return true;
  }
  if (response.status === 404) {
    rememberAccess(cacheKey, false);
    return false;
  }

  console.log(`[ACCESS] Unexpected app response: ${response.status}`);
  return null;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    // ─────────────────────────────────────────────────────────────────────────
    // 0. Handle CORS preflight
    // ─────────────────────────────────────────────────────────────────────────
    if (request.method === "OPTIONS") {
      return handleOptions(request);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // 1. Authenticate: validate the signed cookie
    // ─────────────────────────────────────────────────────────────────────────
    const cookieHeader = request.headers.get("Cookie");
    console.log(`[AUTH] Cookie header present: ${!!cookieHeader}`);

    const cookies = parseCookies(cookieHeader);
    const token = cookies["parletto_assets"];

    if (!token) {
      return unauthorized(request, "No parletto_assets cookie");
    }

    const [payloadB64, sig] = token.split(".");
    if (!payloadB64 || !sig) {
      return unauthorized(request, "Malformed token (missing payload or sig)");
    }

    const expected = await hmacSha256Base64Url(payloadB64, env.COOKIE_SECRET);
    if (sig !== expected) {
      return unauthorized(request, "Invalid signature");
    }

    let payload;
    try {
      payload = JSON.parse(
        new TextDecoder().decode(base64UrlToBytes(payloadB64))
      );
    } catch {
      return unauthorized(request, "Failed to parse payload");
    }

    if (!payload.exp || Number(payload.exp) * 1000 < Date.now()) {
      return unauthorized(request, "Token expired");
    }

    console.log(
      `[AUTH] Valid token for user_id=${
        payload.user_id
      }, org_ids=${JSON.stringify(payload.org_ids)}`
    );

    // ─────────────────────────────────────────────────────────────────────────
    // 2. Route to correct bucket based on path
    // ─────────────────────────────────────────────────────────────────────────
    const pathname = url.pathname;
    let bucket;

    if (isUserPhotoPath(pathname)) {
      console.log(`[ROUTE] User photo path: ${pathname}`);
      bucket = env.USER_PHOTOS_BUCKET;
    } else if (isOrgFilePath(pathname) || isOrgIconPath(pathname)) {
      console.log(`[ROUTE] Org path: ${pathname}`);
      bucket = env.ORG_BUCKET;

      const orgId = extractOrgIdFromPath(pathname);
      if (!orgId) {
        return forbidden(
          request,
          `Could not extract org_id from path: ${pathname}`
        );
      }

      const orgIds = Array.isArray(payload.org_ids)
        ? payload.org_ids.map(Number)
        : [];

      if (!orgIds.includes(orgId)) {
        return forbidden(
          request,
          `User not member of org ${orgId}. User orgs: ${JSON.stringify(
            orgIds
          )}`
        );
      }

      // Only current organization members (and, for files embedded in a
      // private channel or DM, channel members). Checked before the edge
      // cache, which is shared by everyone.
      if (!env.APP_ORIGIN) {
        console.log(`[ERROR] APP_ORIGIN missing`);
        return addCorsHeaders(
          new Response("Misconfigured", { status: 500 }),
          request
        );
      }

      const allowed = await assetAccessAllowed(
        env,
        token,
        payload.user_id,
        pathname.replace(/^\//, "")
      );
      if (allowed === null) {
        return addCorsHeaders(
          new Response("Service Unavailable", { status: 503 }),
          request
        );
      }
      if (!allowed) {
        console.log(`[AUTH] Asset not readable by user ${payload.user_id}`);
        return addCorsHeaders(
          new Response("Not Found", { status: 404 }),
          request
        );
      }
    } else {
      return forbidden(request, `Unknown path pattern: ${pathname}`);
    }

    if (!bucket) {
      console.log(`[ERROR] Bucket binding missing`);
      return addCorsHeaders(
        new Response("Misconfigured", { status: 500 }),
        request
      );
    }

    // ─────────────────────────────────────────────────────────────────────────
    // 3. Serve from edge cache if available
    // ─────────────────────────────────────────────────────────────────────────
    const cacheKey = new Request(url.toString(), {
      method: "GET",
      headers: {},
    });
    const cache = caches.default;

    let response = await cache.match(cacheKey);
    if (response) {
      console.log(`[CACHE] Hit: ${pathname}`);
      return addCorsHeaders(response, request);
    }

    console.log(`[CACHE] Miss: ${pathname}`);

    // ─────────────────────────────────────────────────────────────────────────
    // 4. Cache miss: fetch from R2 bucket
    // ─────────────────────────────────────────────────────────────────────────
    let key = pathname
      .replace(/^\//, "")
      .replace(/^(users|organizations)\//, "");
    console.log(`[R2] Fetching key: ${key}`);

    let obj = await bucket.get(key);

    if (!obj) {
      console.log(`[R2] Not found: ${key}`);
      return addCorsHeaders(
        new Response("Not Found", { status: 404 }),
        request
      );
    }

    const headers = new Headers();
    obj.writeHttpMetadata(headers);
    headers.set("etag", obj.httpEtag);
    headers.set("Cache-Control", `public, max-age=${CACHE_TTL_SECONDS}`);

    response = new Response(obj.body, { headers });

    // ─────────────────────────────────────────────────────────────────────────
    // 5. Store in edge cache (async, don't block response)
    // ─────────────────────────────────────────────────────────────────────────
    ctx.waitUntil(cache.put(cacheKey, response.clone()));
    console.log(`[CACHE] Stored: ${pathname}`);

    return addCorsHeaders(response, request);
  },
};
