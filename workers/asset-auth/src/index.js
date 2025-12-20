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
  // Org files: /:org_id/files/:suffix
  return /^\/\d+\/files\/.+/.test(pathname);
}

function isOrgIconPath(pathname) {
  // Org icons: /organizations/:id/icons/:suffix
  return /^\/organizations\/\d+\/icons\/.+/.test(pathname);
}

function extractOrgIdFromPath(pathname) {
  // Message/file attachments: /:org_id/files/:suffix
  const files = pathname.match(/^\/(\d+)\/files\//);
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
    let key = pathname.replace(/^\//, "");
    console.log(`[R2] Fetching key: ${key}`);

    let obj = await bucket.get(key);

    // Fallback: if path has "users/" prefix but file not found, try without it
    // This handles old blob keys that don't have the "users" prefix
    if (!obj && isUserPhotoPath(pathname)) {
      const fallbackKey = key.replace(/^users\//, "");
      if (fallbackKey !== key) {
        console.log(
          `[R2] Fallback: trying key without "users/" prefix: ${fallbackKey}`
        );
        obj = await bucket.get(fallbackKey);
        if (obj) {
          key = fallbackKey; // Use the actual key for cache storage
          console.log(`[R2] Found with fallback key: ${key}`);
        }
      }
    }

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
