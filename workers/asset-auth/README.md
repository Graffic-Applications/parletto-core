# asset-auth Worker

Serves uploads from private R2 buckets on the assets CDN host
(`asset_cookie.cdn_host`). The app builds static URLs like
`https://<cdn_host>/organizations/1/files/abc.png` and sets a signed
`parletto_assets` cookie (`POST /api/v1/auth/asset_token`). The Worker checks
that cookie and serves the object from R2 through the edge cache.

Without a `cdn_host` the app serves files itself at `/uploads/<key>`
(`UploadsController`), and this Worker isn't used.

## Who may fetch what

| Path | Bucket | Rule |
| --- | --- | --- |
| `/users/:id/photos/*` | `USER_PHOTOS_BUCKET` | valid cookie |
| `/organizations/:id/icons/*` | `ORG_BUCKET` | cookie lists organization `:id`, **and** the app says the user is still a member |
| `/organizations/:id/files/*` | `ORG_BUCKET` | cookie lists organization `:id`, **and** the app says the user may read the file |

Files under `organizations/:id/files/` are message attachments. Once a file
is embedded in a message (or an earlier version of one), only members of that
message's channel may read it. This is the same rule as `/uploads`
(`OrganizationFileAccess#file_readable_by?`). Uploads not yet posted anywhere
are readable by any organization member. The cookie can't express this (it
lists organizations only, and lives for 24 hours), so the Worker asks the app.

Files under `organizations/:id/icons/` are the organization icon and its
custom emoji. Any current member may read them. The cookie still lists an
organization for up to 24 hours after its user is removed, so the Worker asks
the app for these too.

## The access check

For a `files/` or `icons/` path, after the cookie and organization checks and **before**
the edge cache (which is shared by every user), the Worker calls:

```
GET <APP_ORIGIN>/api/v1/auth/asset_access?key=organizations/1/files/abc.png
Authorization: Bearer <the parletto_assets token>
Accept: application/json
```

`Api::V1::AssetAccessController` verifies the token with the shared secret,
loads the user and answers:

- `204`: allowed. The Worker serves the file.
- `404`: not a member of the file's channel or organization, or no such
  file or icon. The Worker answers `404`.
- `401`: bad or expired token. The Worker answers `503`, which shouldn't happen
  since it already checked the token.

The Worker caches `204` and `404` answers in memory for 10 seconds per
user + key (per isolate, at most 5000 entries). Leaving a channel or being
removed from an organization therefore takes up to 10 seconds to apply on the
CDN. Any other answer, a network error,
or a missing `APP_ORIGIN` fails closed: `503` or `500`, and nothing is
served. User photos never call the app.

Why this design: URLs stay static and edge-cacheable, the Worker stays thin,
and the channel rule lives in one place (Rails) instead of being copied into
the cookie or the Worker.

## Configuration

- Secret `COOKIE_SECRET`: same value as Rails `asset_cookie.secret`
  (`npx wrangler secret put COOKIE_SECRET`).
- Var `APP_ORIGIN`: the app's URL, e.g. `https://app.<your-domain>.com`
  (`[vars]` in `wrangler.toml` or the dashboard). Required for attachments.
- R2 bindings `ORG_BUCKET` and `USER_PHOTOS_BUCKET`.

Deploy with `npx wrangler deploy` from this directory. See
[DEPLOYMENT.md](../../DEPLOYMENT.md) and [docs/r2-setup.md](../../docs/r2-setup.md).

## Tests

`test/javascript/workers/assetAuthWorker.test.js` runs the Worker under Jest
(node environment) with fake R2 buckets, edge cache and app. Run it with
`npm test`. The Rails side is covered by
`test/controllers/api/v1/asset_access_test.rb`.
