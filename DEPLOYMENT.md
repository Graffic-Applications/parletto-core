# Deployment Guide

This guide is for running Parletto in production on your own server. Start with the [Self-host with Docker](README.md#self-host-with-docker) section of the README, which covers pulling the prebuilt image or building it from source, creating production credentials, the storage volume, the environment variables and a first run. This file covers what comes after that: email, file uploads, backups, upgrades and troubleshooting.

This guide is from `main`. Sections marked **Since v0.1.3** describe features that v0.1.2 and earlier don't have, such as `PARLETTO_SIGNUP`, the `SMTP_*` variables, `bin/rails parletto:reset_password` and the "Copy link" button for pending invitations. Older images ignore those variables without any warning. The `ghcr.io/graffic-applications/parletto-core:v0.1.3` image (and `latest`) has them.

## Table of Contents

- [Server requirements](#server-requirements)
- [How the production container works](#how-the-production-container-works)
- [TLS](#tls)
- [Email (SMTP)](#email-smtp)
- [File uploads: local disk or Cloudflare R2](#file-uploads-local-disk-or-cloudflare-r2)
- [Docker Compose](#docker-compose)
- [Backups](#backups)
- [Upgrades](#upgrades)
- [Local HTTPS and Cloudflare Tunnel (optional)](#local-https-and-cloudflare-tunnel-optional)
- [Troubleshooting](#troubleshooting)
- [Security checklist](#security-checklist)

## Server requirements

- **Minimum**: 2 GB RAM, 1 CPU core, 10 GB disk
- **Recommended**: 2 GB RAM, 2 CPU cores, 20 GB disk
- Any Linux host that runs Docker ([Prepare a server](README.md#prepare-a-server) installs it on Ubuntu). Ports 80 and 443 must be reachable if Thruster handles TLS. Docker's rules for published ports take precedence over `ufw`, so close ports you don't want public in your cloud provider's firewall, or publish them on `127.0.0.1` only.

The app and its job runner use about 550 MB before anyone signs in. On a 1 GB server (700 MB left for the container), 20 people posting and uploading files got it killed for running out of memory twice in three minutes, while 1.4 GB held the same load. See [the container restarts](#troubleshooting). Under 7 hours of 20 people posting about once a second in all (with live connections, two bots, an upload a minute and a search a minute), memory leveled off at about 650 MB, besides the disk cache, which the kernel gives back when needed. A 2 GB server with no swap held it with nothing killed. Disk is what grows over time: uploads, and about 80 MB of messages a day at that rate.

For how many people and messages one server holds, what slows down first and what to do then, see [docs/sizing.md](docs/sizing.md).

Redis, PostgreSQL and a separate web server are not needed. SQLite holds everything: app data, cache (Solid Cache), the job queue (Solid Queue) and WebSocket pub/sub (Solid Cable). Since v0.1.3, app data can live in PostgreSQL instead, with `docker-compose.postgres.yml` or a `DATABASE_URL` (see [Use PostgreSQL](README.md#use-postgresql)). The other three stay in SQLite.

## How the production container works

- `bin/docker-entrypoint` runs `bin/rails db:prepare` before starting the server. On an empty volume this creates all four databases (`production`, `production_cache`, `production_queue`, `production_cable`) and runs `db/seeds.rb`. On later starts it applies any pending migrations.
- The seeds create demo users only in development, so a fresh production database starts with no accounts. Sign up to create the first one.
- The server is Puma behind Thruster (`./bin/thrust ./bin/rails server`). Thruster listens on port 80, and on port 443 too when `TLS_DOMAIN` is set.
- Background jobs run inside Puma when `SOLID_QUEUE_IN_PUMA=true`. To run them separately, start a second container from the same image and volume with the command `bin/jobs`. One of the two is required (see [Background jobs](#background-jobs-required)).
- `/up` is the health check endpoint. It returns 200 when the app has booted.
- The container reads its secrets from `config/credentials/production.yml.enc`, decrypted with `RAILS_MASTER_KEY`. The README mounts that file into the container read-only, so you never have to bake it into the image. Without credentials, the app boots with only `SECRET_KEY_BASE` set, as in the Docker Compose quick start. Email then works only if you set the `SMTP_*` variables (since v0.1.3; v0.1.2 and earlier have no email without credentials; see [Email](#email-smtp)), and uploads are stored on local disk and served by the app (see [File uploads](#file-uploads-local-disk-or-cloudflare-r2)).

- Two-factor sign-in secrets (Settings → About Me, since v0.1.3) are stored with Active Record encryption. Its keys come from the `active_record_encryption` credentials when they are set (`bin/rails db:encryption:init` prints them), and are otherwise derived from `secret_key_base`, so `SECRET_KEY_BASE` alone is enough and no new variable is needed. Keep that key (or the credentials) stable: if it changes without the old one in `SECRET_KEY_BASE_PREVIOUS` (see [Change SECRET_KEY_BASE](#change-secret_key_base)), the stored secrets can't be read, and members with two-factor sign-in on must sign in with a recovery code, turn it off and set it up again. Recovery codes are stored as SHA-256 digests and keep working. Moving from the derived keys to credentials keys has the same effect, so pick one before members turn it on.

The environment variables are listed in the [README](README.md#environment-variables). Secrets (R2, the asset cookie) go in the credentials. SMTP can go in either place (on v0.1.2 and earlier, only in the credentials). `config/credentials.example.yml` lists every key.

### Change SECRET_KEY_BASE

To change `SECRET_KEY_BASE` on purpose (it leaked, or you are moving to a new one), keep the old value as `SECRET_KEY_BASE_PREVIOUS`, so what was signed or encrypted under it keeps working:

1. Take a backup with `bin/backup`.
2. In `.env`, add `SECRET_KEY_BASE_PREVIOUS=` with the current value, set `SECRET_KEY_BASE` to a new one (`openssl rand -hex 64`), and run `docker compose up -d` (`-e SECRET_KEY_BASE_PREVIOUS=...` with `docker run`). People stay signed in, file links in messages still verify, so editing a message keeps its files, and two-factor secrets and outgoing webhook tokens still decrypt. Everything new is signed and encrypted with the new key only. Web Push is the exception: its key follows `SECRET_KEY_BASE`, so everyone turns notifications on again. Until step 3, `parletto:doctor` and Server health show a Secret key WARN saying what still reads only under `SECRET_KEY_BASE_PREVIOUS`.
3. When convenient, re-sign the file links in messages and re-encrypt the secrets under the new key. This is optional cleanup, and it changes nothing that people see:

   ```bash
   docker compose exec web bin/rails runner 'AttachmentEmbedBackfill.run(logger: method(:puts)); User.where.not(otp_secret: nil).find_each(&:encrypt); OutgoingWebhook.find_each(&:encrypt)'
   ```

4. Once `docker compose exec web bin/rails parletto:key_check` says `under the current key alone, so SECRET_KEY_BASE_PREVIOUS can be removed`, remove the line from `.env` and run `docker compose up -d`. Anyone who hasn't opened Parletto since step 2 is signed out then, because their browser still holds a cookie signed with the old key, so you can leave the variable in place for a few weeks first.

With `active_record_encryption` credentials, two-factor secrets and webhook tokens don't depend on `SECRET_KEY_BASE`, and the rest works the same. Without `SECRET_KEY_BASE_PREVIOUS`, a change signs everyone out, the file links need `AttachmentEmbedBackfill`, members with two-factor sign-in on need a recovery code, and outgoing webhooks have to be created again (see [Back up and restore](README.md#back-up-and-restore)).

## Background jobs (required)

Parletto needs a Solid Queue job runner. `docker-compose.yml` already sets `SOLID_QUEUE_IN_PUMA=true`, which runs it inside the web process. With `docker run`, either pass `-e SOLID_QUEUE_IN_PUMA=true` (as the README does) or start a second container from the same image and volume with the command `bin/jobs`. Do not do both.

Without a job runner the app still serves pages, but:

- Polls with a closing time never close and never post their results message.
- Link previews never appear under messages.
- Password-reset emails are not sent.
- Attachments of deleted messages, and uploads that were never attached to a message, are never deleted from storage.
- "Remind me" reminders never arrive, and "Send later" messages are never posted.
- Messages older than an organization's retention period (Settings → Details) are never deleted.
- Expired sign-in sessions and finished job records pile up in the databases.

The runner also starts the scheduler for the recurring tasks in `config/recurring.yml`: `clear_solid_queue_finished_jobs` (hourly), `cleanup_expired_sessions` (daily at 3am), `purge_abandoned_uploads` (hourly), `close_due_polls` (every 5 minutes), `deliver_due_message_reminders` and `send_due_scheduled_messages` (every minute), `send_away_digests` (every 15 minutes), and `delete_expired_messages` (daily at 4am). To check that they are registered and a scheduler is running:

```bash
docker exec parletto bin/rails runner 'puts "recurring tasks: #{SolidQueue::RecurringTask.count}, schedulers: #{SolidQueue::Process.where(kind: "Scheduler").count}"'
```

Expect `recurring tasks: 8, schedulers: 1` (on v0.1.2, which has only the first two tasks, `recurring tasks: 2`). Under Docker Compose, use `docker compose exec web bin/rails runner ...` with the same script. Zero tasks means the scheduler has never started on this volume. Tasks but zero schedulers means it is not running now. `bin/rails parletto:doctor` (since v0.1.3) also checks that a worker checked in within 5 minutes and that every recurring task ran when it was due (see [Troubleshooting](#troubleshooting)).

## TLS

Production sets `config.force_ssl` and `config.assume_ssl`, so cookies are `Secure` and HSTS is sent. Pick one of these:

- **Thruster**: set `TLS_DOMAIN=chat.example.com` and publish ports 80 and 443. Certificates come from Let's Encrypt and are stored in `/rails/storage/thruster`, inside the volume.
- **Your own reverse proxy** (Caddy, nginx, Traefik, a load balancer): leave `TLS_DOMAIN` unset, terminate TLS in the proxy and forward to the container's port 80. The proxy must accept request bodies of at least 50 MB, the largest attachment: nginx allows only 1 MB unless you set `client_max_body_size 50m;` (or more, for a bot sending several files at once). If the proxy sets its own `Content-Security-Policy` instead of passing Parletto's, it must allow `frame-src 'self' https://www.youtube-nocookie.com https://player.vimeo.com`, or YouTube and Vimeo link previews can't play in place.

If you use Cloudflare in front of the server, set the SSL/TLS mode to "Full".

`DISABLE_SSL=true` turns off `force_ssl` and `assume_ssl`, so the app works over plain HTTP. The Compose quick start sets it so you can try Parletto on http://localhost:3000. Remove it before you expose the server, unless a proxy in front of it deliberately serves plain HTTP.

### Close sign-up on a public domain

**Since v0.1.3.** v0.1.2 and earlier ignore it without any warning, so sign-up stays open to anyone who can reach the server. On v0.1.2, keep the server off the public internet (for example behind a VPN or a proxy that requires a login), or build from source on `main`.

By default anyone who can reach the server can create an account and an organization. Once the server is on a public domain, set `PARLETTO_SIGNUP=invite_only` (in `.env` for Compose, or `-e` for `docker run`) and recreate the container with `docker compose up -d` (`docker compose restart` keeps the old environment, so sign-up stays open). Then:

- The first account can still sign up, so a fresh install can be set up. Do that before you set it, or straight after.
- Everyone else needs an invitation. An owner invites an email address from Organization Settings → Members, and the invitee signs up from the link in the invitation email with that same address. Without SMTP, the owner shares that link by hand: each pending invitation on the members page has a "Copy link" button. Sign-up without a pending, unexpired invitation for that address is refused, and `/signup` says sign-up is by invitation.
- A valid invite link (Organization Settings → Members → "Invite links") also counts as an invitation, for any email address: signing up through it joins that organization. Revoke the link, or give it an expiry or a maximum number of uses, to stop that.
- Only users who own an organization, and the first account, can create organizations. Invited members cannot start their own: they do not see "Create new organization", and `/onboarding/organizations/create` tells them to ask an owner for an invitation.
- People who already have an account log in as usual, and existing accounts keep working.

Any value other than `open` or `invite_only` stops the app at boot, so a typo cannot leave sign-up open. Compose keeps restarting the container, and each attempt logs one line to `docker compose logs web`, for example `PARLETTO_SIGNUP must be open or invite_only, got "closed". Fix it in .env (or -e) and restart.` Fix the value in `.env` and run `docker compose up -d`.

## Email (SMTP)

Email is used for organization invitations, password resets and [away emails](docs/self-hosting.md#away-emails-about-unread-dms-and-mentions).

**Since v0.1.3.** The no-email behavior below, the `SMTP_*` variables and `parletto:reset_password` are new in v0.1.3. On v0.1.2 and earlier, email works only [with credentials](#with-credentials). Without them, v0.1.2 tries to send through SendGrid with no login, so sending an invitation fails with an error and password-reset emails are not delivered.

On `main`, the app runs without email. At boot it logs `SMTP not configured: invitation, password-reset and away emails will not be sent`, `parletto:doctor` warns about Mail, and no email is sent:

- **Invitations** are still created. The members page says email is not configured and shows the sign-up link to share. The link stays available afterwards: each row under Pending Invitations has a "Copy link" button, shown only to owners. On a server reached over plain HTTP the browser does not allow copying, so the link is shown in a message to copy by hand. The invitee signs up (or logs in) with the invited address and finds the invitation waiting.
- **Password resets** cannot be done by the user. The forgot-password screen says email is not configured and to ask the person who runs the server. That person runs `docker compose exec web bin/rails parletto:reset_password EMAIL=ana@example.com` (or `docker exec parletto ...` with `docker run`). This signs the user out everywhere and prints a one-time reset link, valid for 15 minutes, to send them. Add `BASE_URL=https://chat.example.com` if `ACTION_MAILER_HOST` is not set. See [Reset a user's password](README.md#reset-a-users-password).
- **Away emails** about unread DMs and mentions are not sent. In Settings → Notifications the "Email me about unread DMs and mentions when I'm away" checkbox is disabled and says email is not configured on this server. Web Push and in-app notifications still work.

Configure SMTP with environment variables or with credentials. Each setting is read from its environment variable first, then from the credentials.

### With environment variables

**Since v0.1.3.** On v0.1.2 and earlier these variables are ignored. Use [credentials](#with-credentials) instead.

Set these in `.env` (Docker Compose, where `.env.example` has them commented out) or with `-e` on `docker run`:

```bash
SMTP_ADDRESS=smtp.example.com
SMTP_PORT=587                     # default 587; STARTTLS is used when offered
SMTP_USERNAME=your-smtp-user
SMTP_PASSWORD=your-smtp-password
SMTP_AUTHENTICATION=plain         # default plain when SMTP_USERNAME is set; also login, cram_md5
SMTP_FROM=chat@your-domain.com    # sender address, default noreply@example.com
ACTION_MAILER_HOST=chat.your-domain.com
```

`SMTP_ADDRESS` is what turns email on. Leave `SMTP_USERNAME` and `SMTP_PASSWORD` unset for a relay that needs no login. Restart the container after changing them (`docker compose up -d`).

### With credentials

Add an `smtp` section to the `production.yml` you write in [README step 2](README.md#2-create-production-credentials), and rerun the encryption command there:

```yaml
smtp:
  user_name: apikey                # SendGrid uses the literal string "apikey"
  password: YOUR_SMTP_PASSWORD
  address: smtp.sendgrid.net       # any SMTP server works
  port: 587
  authentication: plain
  from_email: team@your-domain.com
```

Then restart the container with the new `production.yml.enc`, and set `ACTION_MAILER_HOST` to your domain so that links in emails point to it. If you have Ruby 3.4.13 locally, `bin/rails credentials:edit --environment production` does the same job. `.dockerignore` keeps the resulting `config/credentials/production.key` out of any image you build, but move it out of the repo directory anyway.

`config/credentials.example.yml` shows every supported key. When the credentials have a `user_name` but no `address`, `port` or `authentication`, they default to `smtp.sendgrid.net`, `587` and `plain`. Without a user name or address there is no default server.

## File uploads: local disk or Cloudflare R2

`config/environments/production.rb` uses the `r2` Active Storage service when the credentials contain `r2.bucket`, and the `local` disk service (`/rails/storage`, inside the volume) otherwise.

**Local disk (default).** Nothing to configure. Avatars, organization icons and message attachments are saved in the volume and served by the app at `/uploads/<key>`. Before sending a file, the app checks that the signed-in user is a member of the file's organization (for avatars: the user themselves or someone sharing an organization). Everyone else gets a 404. Back up the volume to keep uploads (see [Backups](#backups)).

**Cloudflare R2 and the asset Worker (optional).** Use this to keep uploads off the server and serve them from a CDN. It needs all of the following:

1. **An R2 bucket and credentials.** Follow [docs/r2-setup.md](docs/r2-setup.md) and put the real keys in the production credentials:
   ```yaml
   r2:
     access_key_id: YOUR_ACCESS_KEY_ID
     secret_access_key: YOUR_SECRET_ACCESS_KEY
     bucket: your-bucket-name
     endpoint: https://your-account-id.r2.cloudflarestorage.com
   # optional: with this bucket set, user photos go there; any key left out is taken from r2:
   r2_user_photos:
     bucket: your-user-photos-bucket
   ```
2. **The asset Worker and CDN host.** The app does not hand out direct R2 URLs. It builds `https://<cdn_host>/<key>` URLs, and the Worker in `workers/asset-auth` serves those after it checks a signed cookie that the app issues. Without a `cdn_host`, the app serves files itself as on local disk. Add to credentials:
   ```yaml
   asset_cookie:
     secret: <output of `bin/rails secret`>   # shared with the Worker
     domain: .your-domain.com                 # cookie domain covering app and assets hosts
     cdn_host: assets.your-domain.com
   ```
3. **Deploy the Worker** with [Wrangler](https://developers.cloudflare.com/workers/wrangler/):
   ```bash
   cd workers/asset-auth
   npx wrangler deploy
   npx wrangler secret put COOKIE_SECRET   # paste asset_cookie.secret
   ```
   Bind your buckets in `wrangler.toml` (`ORG_BUCKET`, `USER_PHOTOS_BUCKET`) and set the `APP_ORIGIN` var to your app's URL (e.g. `https://app.your-domain.com`). The Worker asks the app at `APP_ORIGIN/api/v1/auth/asset_access` before serving a message attachment or an organization icon or custom emoji, so they reach current organization members only, and files in private channels and DMs reach channel members only. Without `APP_ORIGIN` attachments and icons return 500, and if the app is unreachable they return 503. Avatars do not need it. See [workers/asset-auth/README.md](workers/asset-auth/README.md). Route `assets.your-domain.com/*` to the Worker. Your app and assets hosts must share a parent domain so the cookie reaches both.
4. To check the setup, request `https://assets.your-domain.com/<key>`. It should return 401 without the `parletto_assets` cookie and 200 when you are signed in. A file posted in a private channel returns 404 for organization members outside that channel.

## Docker Compose

`docker-compose.yml` at the repository root runs one `web` service with the `parletto_storage` volume on `/rails/storage` (Docker names it `<project>_parletto_storage`, where the project defaults to the directory name; see `docker volume ls`), a health check on `/up` (it asks Puma on port 3000 inside the container, so it works with and without `TLS_DOMAIN`), and `SOLID_QUEUE_IN_PUMA=true`. It reads `.env`, starting from `.env.example`. The [README quick start](README.md#quick-start-with-docker-compose) covers a local trial.

In a clone, leave `docker-compose.yml` as it is and put your changes in a `docker-compose.override.yml` next to it, which Compose reads automatically. A new version can change `docker-compose.yml`, and an edited copy makes `git checkout` stop when you [upgrade](UPGRADING.md). The steps below use this file:

```yaml
# docker-compose.override.yml
services:
  web:
    ports:
      - "443:443"
    # Only once production.yml.enc exists (step 4):
    # volumes:
    #   - ./production.yml.enc:/rails/config/credentials/production.yml.enc:ro
```

Keep the `volumes:` lines commented out until the file exists. If you mount a path that doesn't exist, Docker creates an empty directory with that name, owned by root, mounts it, and the app starts without credentials. The later `cp` of the real file into place then fails, and only `sudo rmdir production.yml.enc` clears the way.

For a server:

1. Point a DNS `A` record (and `AAAA` for IPv6) for your domain at the server. Open ports 80 and 443 in the server's firewall, and in your cloud provider's firewall if it has one, plus 22 for SSH. Thruster asks Let's Encrypt for the certificate when the first HTTPS request arrives, and Let's Encrypt checks the domain through those ports. Until DNS points at the server, HTTPS fails, and `docker compose logs web` shows `TLS handshake error` lines with `acme/autocert`.
2. In `.env`, delete `DISABLE_SSL=true` and set `TLS_DOMAIN` and `ACTION_MAILER_HOST` to your domain.
3. Set `PARLETTO_PORT=80` in `.env`, replacing any `PARLETTO_PORT` from a trial, and create `docker-compose.override.yml` as above. Or keep the port and put your own TLS proxy in front.
4. Run `docker compose up -d` and open `https://` with your domain. The first request takes a few seconds while the certificate is issued. A session from the plain-HTTP trial doesn't carry over, so sign in again.
5. For SMTP, uncomment and fill in the `SMTP_*` lines in `.env` (see [Email](#email-smtp)). Since v0.1.3; on v0.1.2 and earlier, put SMTP in the credentials as in step 6.
6. For R2 (or SMTP in credentials), create credentials as in [README step 2](README.md#2-create-production-credentials). Copy `production.yml.enc` next to `docker-compose.yml`, uncomment the mount in `docker-compose.override.yml`, and set `RAILS_MASTER_KEY` in `.env` to the contents of `production.key`.
7. Set up the admin account if you haven't yet, then set `PARLETTO_SIGNUP=invite_only` in `.env` and run `docker compose up -d` so strangers cannot sign up (see [Close sign-up on a public domain](#close-sign-up-on-a-public-domain)). Not in v0.1.2, which ignores this setting and leaves sign-up open.

To upgrade, follow [UPGRADING.md](UPGRADING.md): back up the volume, run `docker compose pull` (or, if you build from source, `git checkout` the new version and `docker compose build`), then `docker compose up -d`. Migrations run when the container starts. It also covers what to check in the logs, pinning a version, how to roll back and what each version changes.

## Backups

All data is in the storage volume. To make a consistent copy of the main database while the app is running, use SQLite's backup command:

```bash
mkdir -p backups
STAMP=$(date +%Y%m%d-%H%M%S)
docker exec parletto sqlite3 /rails/storage/production.sqlite3 ".backup '/rails/storage/backup-$STAMP.sqlite3'"
docker cp parletto:/rails/storage/backup-$STAMP.sqlite3 ./backups/
docker exec parletto rm /rails/storage/backup-$STAMP.sqlite3
```

These commands use the container name `parletto` from the README's `docker run` setup. Without `mkdir`, the copy fails with `no such directory`. The last command removes the copy from the volume, so old backups don't pile up there. In a clone of this repository, `backups/` is in `.gitignore` and `.dockerignore`, so it stays out of commits and image builds.

Under Docker Compose, run `bin/backup` instead, from the directory with `docker-compose.yml`. It backs up every database and the uploads in one go (with [PostgreSQL](README.md#use-postgresql), a `pg_dump` of the main database from the `db` service), and `bin/restore` puts a backup back. The README's [Back up and restore](README.md#back-up-and-restore) section covers both and a nightly cron line.

The cache, queue and cable databases can be recreated, so of the databases only `production.sqlite3` needs a backup (`bin/backup` copies them all anyway). Uploads stored on local disk are files in the same volume (`/rails/storage`, excluding the `*.sqlite3` files), so copy those too. If you store uploads in R2, back them up separately. Keep backups off the server, with a copy of the `SECRET_KEY_BASE` you run with (and `RAILS_MASTER_KEY`, if you use credentials): a backup restored under a different key loses two-factor secrets and signs everyone out (see [Back up and restore](README.md#back-up-and-restore)). `bin/restore` ends with `bin/rails parletto:key_check`: if the backup was written under a different key it leaves the app stopped and exits 1, and `parletto:doctor` and Server health show a Secret key FAIL until the old `SECRET_KEY_BASE` is back in `.env`. If you changed the key on purpose since the backup, put the old one in `SECRET_KEY_BASE_PREVIOUS` instead and the check passes with a WARN (see [Change SECRET_KEY_BASE](#change-secret_key_base)).

Space and time, measured on an install with 100k messages and 3 GB of uploads: a backup directory is about as large as the uploads, and `--archive` needs about twice that free on the host until it has packed the directory and deleted it. Photos and PDFs barely compress, so the archive is about as large as the directory. The directory took 12 s and the archive 72 s. While `bin/backup` reads the uploads, the container's memory in `docker stats` climbs towards its limit. That is file cache, which is given back as needed (the app itself stayed at about 350 MB), not a leak. `bin/restore` needs free space in the volume for the whole backup, and an archive needs its size again on the host to unpack. An upload that finishes while `bin/backup` runs can be in the backup without its database row, and nothing links to that file. A message with a file that is deleted while `bin/backup` runs can be in the backup without the file: after a restore that message is back, with its file missing. With [PostgreSQL](README.md#use-postgresql), measured with 100k messages and 1 GB of uploads under load: the `pg_dump` of a 92 MB database took 1 s and is 6.7 MB, and the whole `--archive` took 25 s. `bin/restore` also needs free space in the `parletto_postgres` volume for about twice the database (171 MB for those 92 MB; `docker compose exec db psql -U parletto -d parletto_production -c "SELECT pg_size_pretty(pg_database_size(current_database()))"` gives its size). A backup restores into the same PostgreSQL major version or a newer one (16 into 17 works), not an older one.

## Upgrades

```bash
git fetch --tags
git checkout vX.Y.Z    # a release, or: git switch main && git pull
docker build --build-arg PARLETTO_REVISION=$(git rev-parse --short HEAD) -t parletto .
docker stop parletto && docker rm parletto
docker run -d --name parletto ...   # same flags, volume and credentials as before
```

Migrations run automatically when the container starts. Take a [backup](#backups) first, and read the [CHANGELOG](CHANGELOG.md) and [UPGRADING.md](UPGRADING.md#4-check-the-logs) step 4 for what the logs print, and the [version notes](UPGRADING.md#version-notes). A plain `git pull` stops with `You are not currently on a branch` once you have checked out a tag. If `docker build` fails, run it again before you stop the old container. With Docker Compose, follow [UPGRADING.md](UPGRADING.md) instead. Afterwards `docker exec parletto bin/rails parletto:doctor` should show `Migrations` as OK.

## Local HTTPS and Cloudflare Tunnel (optional)

You only need this to test the CDN signed-cookie flow in development. Plain `bin/dev` on http://localhost:3000 is enough for everything else.

### HTTPS on localhost

```bash
brew install mkcert
mkcert -install
mkcert localhost     # creates localhost.pem and localhost-key.pem in the project root
```

When those files exist, Puma serves HTTPS on port 3000 (see `config/puma.rb`).

### Cloudflare Tunnel

The asset cookie must be shared between the app host and the assets host, for example `dev.your-domain.com` and `assets-dev.your-domain.com`. To do that, expose your dev server on a subdomain of a domain you control:

```bash
brew install cloudflare/cloudflare/cloudflared
cloudflared tunnel login
cloudflared tunnel create <tunnel-name>
cloudflared tunnel route dns <tunnel-name> dev.your-domain.com
cp cloudflared.config.example.yml ~/.cloudflared/config.yml   # set your tunnel ID and hostname
```

The tunnel sends `/vite-dev/*` and `/@vite/*` to Vite (port 3036) and everything else to Rails (port 3000), over plain HTTP.

Start the dev server with `DEV_HOST` set, so Rails and Vite serve HTTP and accept the tunnel hostname:

```bash
DEV_HOST=dev.your-domain.com bin/dev
cloudflared tunnel run <tunnel-name>
```

If HMR does not update through the tunnel, add a Cloudflare Cache Rule that bypasses the cache for `dev.your-domain.com`. If the tunnel returns EOF errors, the dev server was almost certainly started without `DEV_HOST`.

## Troubleshooting

**Start with the doctor** (since v0.1.3). `docker exec parletto bin/rails parletto:doctor` (`docker compose exec web bin/rails parletto:doctor` with Compose) checks the credentials, `ACTION_MAILER_HOST`, SMTP, the storage volume and free space, the R2 bucket, pending migrations, `PRAGMA integrity_check` and that the job runner and its recurring tasks are running. It prints OK, WARN or FAIL with a fix for each, changes nothing, sends no email and exits 1 when a check fails. See [Check your install](README.md#check-your-install).

**Container exits on boot.** Check `docker logs parletto`.
- `Missing secret_key_base` or `ActiveSupport::MessageEncryptor::InvalidMessage`: with Compose and no credentials, `SECRET_KEY_BASE` is missing from `.env`. With credentials, the `RAILS_MASTER_KEY` does not match the mounted `production.yml.enc`, or the file is not mounted.
- `PARLETTO_SIGNUP must be open or invite_only`: fix the value in `.env` (see [Close sign-up on a public domain](#close-sign-up-on-a-public-domain)).

**Secret key FAIL after changing `SECRET_KEY_BASE` on purpose.** Put the old value in `SECRET_KEY_BASE_PREVIOUS` in `.env` and run `docker compose up -d`: the check becomes a WARN, and two-factor secrets and file links read again. `AttachmentEmbedBackfill` is then optional cleanup. Remove the variable once `parletto:key_check` reports the current key alone. See [Change SECRET_KEY_BASE](#change-secret_key_base).

**Signed out immediately or sign-in does not stick.** Cookies are `Secure`, so you need HTTPS everywhere except `localhost`, unless `DISABLE_SSL=true`. Check that TLS is set up and that your proxy sends `X-Forwarded-Proto: https`.

**Real-time updates not arriving.** Production uses Solid Cable, which stores messages in `production_cable.sqlite3`. Check that the volume is mounted and writable. If a reverse proxy sits in front of the app, it must pass WebSocket upgrades for `/cable`.

**Emails not sending.** If the boot log says `SMTP not configured`, set `SMTP_ADDRESS` (or the `smtp` credentials). Otherwise check the `SMTP_*` variables or `smtp` credentials, `ACTION_MAILER_HOST`, and that background jobs are running (`SOLID_QUEUE_IN_PUMA=true` or a `bin/jobs` container). To test from a console:

```bash
docker exec -it parletto bin/rails runner \
  'ActionMailer::Base.mail(from: "test@example.com", to: "you@example.com", subject: "Test", body: "Test").deliver_now'
```

**Uploads fail or images do not show.** See [File uploads](#file-uploads-local-disk-or-cloudflare-r2). For a 404 from `/uploads/...`, check that you are signed in as a member of the file's organization. For a 401 or 403 from the assets host, check that the Worker's `COOKIE_SECRET` matches `asset_cookie.secret`, that the R2 bindings are right, that `APP_ORIGIN` points at the app (a 500 or 503 for attachments only), and that the `parletto_assets` cookie is set on your parent domain (browser DevTools → Application → Cookies).

**Database locked errors.** Only one container should write to a given volume, apart from an optional `bin/jobs` container. Check free disk space and `bin/rails db:migrate:status`.

**Disk full.** Posting, editing and uploading fail with an error, and an upload says "No space left on device". Nothing already saved is lost. With SQLite, each failed request logs `SQLite3::SQLException: cannot rollback - no transaction is active`: SQLite already undid the write because the disk is full. Check with `docker compose exec web df -h /rails/storage` (or the doctor's Disk space line) and free space. The app works again at once, without a restart.

**`bin/restore` stops with `no space left on device`.** By then it has removed the databases and copied only part of the backup, and it leaves the app stopped. Don't start the app: it would come up empty, with the doctor showing no failure. Free space in the volume for the whole backup (`docker compose run --rm --no-deps web df -h /rails/storage`) and run `bin/restore` again.

**`bin/restore` stops in `pg_restore`** (with `docker-compose.postgres.yml`). `could not extend file ... No space left on device`, or `server closed the connection unexpectedly` with the db service then restarting over and over on `FATAL: could not write to file "pg_wal/...": No space left on device`, means the `parletto_postgres` volume is full, not the storage volume. Don't start the app: cut short late, PostgreSQL has every row but no unique indexes or foreign keys, and the app then comes up healthy with the doctor showing no failure. Free space for about twice the database (`docker compose run --rm --no-deps --entrypoint df db -h /var/lib/postgresql/data`) and run `bin/restore` again. `pg_restore: error: unsupported version (1.15) in file header` means the db service runs an older PostgreSQL than the one that made the backup: run it on the same major version or a newer one, then run `bin/restore` again.

**Pages and posting get slower as the history grows** (SQLite, up to v0.1.2). Until a database is analyzed, SQLite plans queries without statistics. Two queries then read every message on the server: one for each new message, and the Threads badge, which every open tab asks for on each thread reply. At 40,000 messages the badge took 0.8 s, and a fresh page took 1.4–1.9 s to show the newest message. Run `docker compose exec web sqlite3 /rails/storage/production.sqlite3 ANALYZE` (under a second there, safe while the app runs): the badge then took 14 ms and the page 0.24 s. Later releases analyze the database every hour on their own.

**The log shows `"status":502` for requests that Rails answered `Completed 200`.** The browser went away before the answer arrived (a tab closed or reloaded during page load), and Thruster logs that as 502. It is not an error unless people see it. Match the `request_id` of the Thruster line to the Rails line to tell.

**The disk fills up faster than uploads explain.** Look at what is big: `docker compose exec web du -sh /rails/storage/*` for the databases and uploads, and `sudo du -sh /var/lib/docker/containers/*/*-json.log` for container logs. Up to v0.1.2, `production_cable.sqlite3` held a day of live updates, about 3 GB for 20 people posting all day, and Docker kept the app's log forever, about 2 GB a week. Later releases cap both, but an existing cable database keeps its size until `docker compose exec web sqlite3 /rails/storage/production_cable.sqlite3 VACUUM` runs, and the log limit applies after `docker compose up -d` recreates the container.

**The container restarts and its log shows no error.** The kernel stopped it for using too much memory (exit code 137). Compose's `restart: unless-stopped` starts it again within seconds, and open pages reconnect on their own. After the restart, `docker inspect` shows a higher `RestartCount` but no longer `OOMKilled`; `docker events --since 1h --filter event=oom` lists the kills. If it keeps happening, the server is below the [minimum](#server-requirements). For a few minutes after, the doctor's Jobs line also counts the killed run's job processes. A container stopped with `docker kill` or `docker stop` is not restarted: start it with `docker compose up -d`.

**PostgreSQL is down** (with `docker-compose.postgres.yml`). Every page and API call answers 500 and the log says `There is an issue connecting with your hostname: db`, while `/up` still answers 200, so the container stays healthy. Live updates keep working, because they go through SQLite. Start it with `docker compose up -d db` (`docker compose logs db` says why it stopped). The app reconnects without a restart, and scheduled messages and reminders that fell due meanwhile go out within a minute.

## Security checklist

1. Never commit `config/credentials/*.key` or `.env` files.
2. Serve the app over HTTPS only.
3. Keep `production.key` (`RAILS_MASTER_KEY`) private and backed up, and keep it out of the repo directory when you build images.
4. Back up `production.sqlite3` regularly and store the backups off the server.
5. Rebuild regularly to pick up Ruby, gem and npm security updates.
6. On a public domain, set `PARLETTO_SIGNUP=invite_only` so only invited people can sign up. Since v0.1.3: v0.1.2 ignores the setting, so keep a v0.1.2 server off the public internet or build from `main`.
7. People can turn on two-factor sign-in with an authenticator app (Settings → About Me, since v0.1.3). It doesn't need email. Keep `SECRET_KEY_BASE` (or the `active_record_encryption` credentials) stable, see [How the production container works](#how-the-production-container-works). Someone who lost both their app and their recovery codes asks you to turn it off with `docker exec -it parletto bin/rails "parletto:two_factor:reset[alice@example.com]"` (`docker compose exec web ...` with Compose); verify their identity out of band first, see [Two-factor sign-in](docs/security.md#two-factor-sign-in). Owners can require it for everyone in their organization (Organization Settings → Details → "Require two-factor sign-in for all members"); members without it are asked to set it up before they can use the organization.
8. People can delete their own account (Settings → About Me, since v0.1.3). It anonymizes the user, and their messages stay, shown as "Deleted user". See [Deleting an account](docs/security.md#deleting-an-account) for what is removed and what stays. Backups made before the deletion still hold their old name and email, so expire old backups if you need to honor erasure requests.
