# Cloudflare R2 Setup Guide

This guide explains how to configure Cloudflare R2 for:

- **Organization-scoped objects** (message attachments, organization icons) via an **organization bucket**
- **User profile photos** via a separate **user photos bucket**

It also documents the **signed-cookie + Worker + Cache API** architecture for serving private assets with CDN-level performance.

## Architecture Overview

```
Browser                    Cloudflare Edge                         R2 (Private)
   │                            │                                       │
   │  GET /3/files/abc.png      │                                       │
   │  Cookie: parletto_assets   │                                       │
   ├───────────────────────────►│                                       │
   │                            │                                       │
   │                     ┌──────┴──────┐                                │
   │                     │   Worker    │                                │
   │                     │ (validates  │                                │
   │                     │  cookie)    │                                │
   │                     └──────┬──────┘                                │
   │                            │                                       │
   │                     Cache hit? ──Yes──► Return cached response     │
   │                            │                                       │
   │                           No                                       │
   │                            │                                       │
   │                     Route by path:                                 │
   │                     /users/* → USER_PHOTOS_BUCKET                  │
   │                     /* → ORG_BUCKET                                │
   │                            │                                       │
   │                            ├──────────────────────────────────────►│
   │                            │         R2 binding (private)          │
   │                            │◄──────────────────────────────────────┤
   │                            │                                       │
   │                     Cache response                                 │
   │                     (Cache API)                                    │
   │                            │                                       │
   │◄───────────────────────────┤                                       │
   │        Response            │                                       │
```

**Key points:**

1. **R2 buckets are PRIVATE** — no public access, no custom domain attached to bucket
2. **Single custom domain routes to the Worker** (e.g., `assets.<your-domain>.com`)
3. **Worker routes to the correct bucket based on path**:
   - `/users/:id/photos/*` → `USER_PHOTOS_BUCKET`
   - `/organizations/:id/files/*` → `ORG_BUCKET`
   - `/organizations/:id/icons/*` → `ORG_BUCKET`
4. **Worker validates the signed cookie** before serving anything. For message attachments (`/organizations/:id/files/*`) and organization icons and custom emoji (`/organizations/:id/icons/*`) it also asks the app whether the user may read the file (`APP_ORIGIN/api/v1/auth/asset_access`), so they reach current organization members only, and files in private channels and DMs reach channel members only. See [workers/asset-auth/README.md](../workers/asset-auth/README.md).
5. **Worker uses Cache API** to store assets at the edge

## Why not presigned GET URLs?

Presigned URLs include unique signature and expiry query params, which prevents Cloudflare from caching. Each user gets a unique URL = 0% cache hit rate.

With this architecture, URLs are static (`https://assets.<your-domain>.com/3/files/abc.png`) and cacheable. Authorization happens via cookie, not URL.

## Prerequisites

1. A Cloudflare account with R2 enabled
2. Two R2 buckets created (**keep them private**):
   - `organizations-<env>` (e.g., `organizations-dev`, `organizations-prod`)
   - `users-<env>` (e.g., `users-dev`, `users-prod`)
3. R2 API credentials (Access Key ID and Secret Access Key)
4. A Cloudflare zone for your app domain

## Configuration Steps

### 1. Create the R2 buckets (Private)

1. Log in to the Cloudflare dashboard
2. Navigate to **R2 Object Storage**
3. Create two buckets:
   - `organizations-<env>`
   - `users-<env>`
4. **Keep them private** — do NOT enable R2.dev subdomain or add a custom domain to the bucket

### 2. Generate R2 API credentials

1. In the Cloudflare dashboard, go to **R2 > Manage R2 API Tokens**
2. Create an API token
3. Select **Object Read & Write** permissions
4. Save the **Access Key ID** and **Secret Access Key** securely

### 3. Get your R2 endpoint URL

Your R2 endpoint URL will be in this format:

```
https://<account-id>.r2.cloudflarestorage.com
```

### 4. Configure Rails credentials

Edit credentials (development shown):

```bash
bin/rails credentials:edit --environment development
```

Add:

```yaml
# Organization bucket (private per-org)
r2:
  access_key_id: YOUR_R2_ACCESS_KEY_ID
  secret_access_key: YOUR_R2_SECRET_ACCESS_KEY
  bucket: organizations-dev
  endpoint: https://<account-id>.r2.cloudflarestorage.com

# User photos bucket (accessible to any signed-in user)
r2_user_photos:
  access_key_id: YOUR_R2_ACCESS_KEY_ID
  secret_access_key: YOUR_R2_SECRET_ACCESS_KEY
  bucket: users-dev
  endpoint: https://<account-id>.r2.cloudflarestorage.com

# Signed-cookie asset CDN
asset_cookie:
  # Shared secret used by BOTH Rails and the Cloudflare Worker
  # Generate with: openssl rand -base64 48
  secret: YOUR_LONG_RANDOM_SECRET

  # Allows cookie to be sent to the assets subdomain
  # (e.g., ".<your-domain>.com" so it works for app.<your-domain>.com and assets.<your-domain>.com)
  domain: .<your-domain>.com

  # CDN host (points to the Worker, not the bucket)
  cdn_host: assets.<your-domain>.com
```

**Tip**: See `config/credentials.example.yml` for structure.

### 5. Verify Active Storage configuration

- `config/storage.yml` defines both services:
  - `r2` (organization bucket)
  - `r2_user_photos` (user photos bucket)

In production, the app uses the `:r2` service by default (org bucket). User photos are configured to use `:r2_user_photos` when that bucket is present.

### 6. Deploy the Cloudflare Worker

The Worker lives in `workers/asset-auth/`.

#### Deploy with Wrangler

```bash
cd workers/asset-auth
npx wrangler deploy
```

#### Add R2 bucket bindings

In the Cloudflare dashboard (or via `wrangler.toml`):

1. Go to **Workers & Pages** → select your Worker
2. Go to **Settings** → **Bindings**
3. Add R2 bucket bindings:
   - Name: `ORG_BUCKET` → Bucket: `organizations-<env>`
   - Name: `USER_PHOTOS_BUCKET` → Bucket: `users-<env>`

#### Add the cookie secret

```bash
cd workers/asset-auth
npx wrangler secret put COOKIE_SECRET
# Paste the same value as asset_cookie.secret from Rails credentials
```

#### Set the app origin

Set the `APP_ORIGIN` var (in `wrangler.toml` `[vars]` or the dashboard) to your app's URL, e.g. `https://app.<your-domain>.com`. The Worker calls it to check access to message attachments.

### 7. Configure custom domain (route to Worker)

Create a DNS record for your asset host:

| Type  | Name   | Target                      | Proxy |
| ----- | ------ | --------------------------- | ----- |
| CNAME | assets | `<your-worker>.workers.dev` | ✅    |

Or configure a Worker route in the dashboard:

- `assets.<your-domain>.com/*` → `<your-worker-name>`

**Important:** The custom domain points to the **Worker**, not the R2 bucket.

### 8. Test the setup

1. Start the app: `bin/dev`
2. Log in
3. Upload a user photo and an organization icon
4. Inspect rendered URLs in browser DevTools:
   - Should be static CDN URLs (no `X-Amz-` query params)
   - Should all use the same host (your configured `cdn_host`)
5. Check that requests include the `parletto_assets` cookie
6. Verify caching:
   - First request: Worker fetches from R2
   - Second request: Should be served from edge cache (check `cf-cache-status` header)

## How It Works

1. **Cookie issuance**: When a user logs in, Rails issues a `parletto_assets` cookie via `POST /api/v1/auth/asset_token`. The cookie contains `{ user_id, org_ids[], session_id, exp }` signed with HMAC-SHA256. Logout and account deletion delete it, and the file and icon check in `/api/v1/auth/asset_access` refuses it once its session is signed out.

2. **URL generation**: Rails generates static CDN URLs: `https://{cdn_host}/{key}`

3. **Asset request**: Browser requests asset from CDN host with the cookie attached.

4. **Worker validation**:

   - Validates cookie signature and expiry
   - Routes to correct bucket based on path pattern
   - For org assets: checks that `org_id` is in the cookie's `org_ids`, then asks the app (`/api/v1/auth/asset_access`) whether the user is still a member and, for message attachments, a member of the message's channel
   - For user photos: just requires valid cookie (any signed-in user)

5. **Edge caching**:

   - Cache hit → return immediately
   - Cache miss → fetch from R2, cache with Cache API, return

6. **Cookie refresh**: Frontend periodically refreshes the cookie (every 12 hours) to keep it valid.

## Security Notes

- **Never commit real credentials** to version control
- Rails credentials are encrypted, but keep the `*.yml.enc` files and their keys out of the repository anyway (`.gitignore` ignores both)
- R2 buckets have no public access — only the Worker can read from them
- Org bucket access is restricted by org membership via the cookie's `org_ids`, re-checked against the app (cached for at most 10 seconds) so removed members lose access
- The CDN caches assets, but only authorized users can trigger cache population

### Development vs Production

- **Development**: can fall back to local storage or presigned URLs if CDN host isn't configured
- **Production**: uses local disk unless `r2.bucket` is set; the CDN URLs and Worker are used only when `asset_cookie.cdn_host` is set
