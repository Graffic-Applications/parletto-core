<p align="center">
  <img src="public/logo.png" alt="Parletto" width="96" height="96">
</p>

# Parletto

Parletto is an open-source team chat app you can run yourself. It has organizations, public channels, direct messages, threaded replies, @mentions, emoji reactions and real-time delivery over WebSockets. A green dot shows which members are online, and anyone can hide their own from Settings → Notifications. It is a Ruby on Rails 8.1 app with a React front end and SQLite for storage, so one Docker container on one server is enough to run it. Uploaded files are stored on local disk by default, with Cloudflare R2 as an option. A hosted version is available at [app.parletto.com](https://app.parletto.com) if you would rather not run it yourself.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/desktop-dark.png">
  <img src="docs/images/desktop-light.png" alt="Parletto on a desktop browser: the sidebar lists channels and direct messages, the Tech Talk channel shows three messages with emoji reactions, and the thread panel on the right shows the replies to the first message">
</picture>

The desktop app with a thread open, from the sample data `bin/setup` seeds.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/phone-dark.png">
  <img src="docs/images/phone-light.png" alt="Parletto on a phone: the Tech Talk channel with its messages, emoji reactions, a View thread link and the composer at the bottom" width="300">
</picture>

The same channel on a phone.

## Project status

Parletto is in early access and has not reached 1.0. The newest release is v0.1.2, and one maintainer runs the project. `main` is deployed continuously and is the supported line: security fixes land there, as [SECURITY.md](SECURITY.md) describes. Releases are tagged from `main` from time to time, and until 1.0 a release can change things without a deprecation period, so read the [CHANGELOG](CHANGELOG.md) before you upgrade. Parletto is self-hostable and released under the [MIT License](LICENSE).

## Parletto and Parletto Pro

This repository, parletto-core, is the open-source app. Parletto Pro is the hosted service at [app.parletto.com](https://app.parletto.com). It runs a private fork of parletto-core that takes every change from this repository by merge and adds what only the hosted service needs, such as its deployment setup. Features, fixes and the API are built here first, so what you self-host from `main` is the same chat app the hosted service runs. An organization on the hosted service can be exported and imported into your own server (see [Import a Parletto export](#import-a-parletto-export)).

## How it is built

| Part | What it uses |
| --- | --- |
| Back end | Ruby 3.4.7, Rails 8.1 |
| Front end | React 19 + TypeScript single-page app, bundled by Vite ([vite_rails](https://vite-ruby.netlify.app/)), styled with Tailwind CSS |
| Server-rendered views | ERB is used only for the page shell that boots React (`app/views/layouts/react.html.erb`) and for emails |
| Rich text | Trix and Action Text |
| Database | SQLite, used for app data, cache (Solid Cache), jobs (Solid Queue) and WebSockets (Solid Cable) |
| Real time | Action Cable (async adapter in development, Solid Cable in production; no Redis needed) |
| File storage | Local disk by default; Cloudflare R2 and an asset CDN optionally (see [Cloudflare R2 is optional](#cloudflare-r2-is-optional)) |

The app started out with Hotwire/Stimulus views. Those Stimulus controllers have since been replaced by React. New UI goes in `app/javascript/react/`. The JSON API it talks to is under `app/controllers/api/v1/`.

## Run it locally

### Prerequisites

- **Ruby 3.4.7** (the version in `.ruby-version`, used by CI and the Docker image, and the recommended local version). Install it with a version manager such as [rbenv](https://github.com/rbenv/rbenv), [mise](https://mise.jdx.dev/) or [asdf](https://asdf-vm.com/). With rbenv, run `rbenv install 3.4.7`, which compiles Ruby from source (see the Debian/Ubuntu packages below). With mise, run `mise settings add idiomatic_version_file_enable_tools ruby` once, then `mise install` in the clone. mise does not read `.ruby-version` until you turn that setting on, and `mise use ruby@3.4.7` writes an untracked `mise.toml` into the clone. A newer Ruby, such as Homebrew's current `ruby` (4.0.x), also works for local development: `bundle install` succeeds with the committed `Gemfile.lock`, and `bin/rails test` passes on Ruby 4.0.7.
  - The `sqlite3` and `nokogiri` gems install precompiled when your platform is listed under `PLATFORMS` in `Gemfile.lock`. If `bundle install` asks you to add your platform, or asks for pkg-config because it is compiling a gem from source, run `bundle lock --add-platform <platform>` (`ruby -e 'puts Gem::Platform.local'` prints it) and include the lockfile change in your pull request.
- **Node.js 20.19+ or 22.12+** with npm (Vite 8 requires `^20.19.0 || >=22.12.0`; CI uses Node 20 and the Docker image installs Debian's Node 20.19). Below Node 22.18, `npm ci` prints `EBADENGINE` warnings for the `@babel/*` 8 packages, which only Jest uses. They are harmless, and `npm test` passes on Node 20. Use Node 22.18+ or 24.11+ for a clean install. Debian 12 and Ubuntu 24.04 package Node 18, which is too old, so install Node with a version manager (for example `mise use --global node@22`) or from [NodeSource](https://github.com/nodesource/distributions) on those releases. Debian 13's packaged Node 20.19 works.
- **SQLite 3** (preinstalled on macOS and most Linux distributions)
- **libvips**, which Active Storage uses to read image uploads (avatars, organization icons, attachments) and which some tests need: `brew install vips` on macOS
- **Git**

On Debian/Ubuntu you also need build tools for native gems, libvips and time zone data: `sudo apt-get install build-essential libyaml-dev libsqlite3-dev pkg-config libvips tzdata`. To compile Ruby with rbenv or asdf, also install `libssl-dev zlib1g-dev libffi-dev`. Without them, `rbenv install 3.4.7` stops with `zlib.h: No such file or directory`.

### Set up and start

```bash
git clone https://github.com/grafficmedia/parletto-core.git
cd parletto-core
bin/setup          # installs gems and npm packages, creates and seeds the database, then starts bin/dev
```

`bin/setup` finishes by running `bin/dev`. Use `bin/setup --skip-server` if you only want it to set things up. After the first run, start the app with:

```bash
bin/dev
```

`bin/dev` uses [foreman](https://github.com/ddollar/foreman), installing it first if needed, to start three processes from `Procfile.dev`:

- `web`: Rails/Puma on port 3000
- `vite`: the Vite dev server on port 3036, with hot reloading for the React app
- `css`: the Tailwind watcher

Open **http://localhost:3000** and sign in with a seeded account: `alice@example.com` / `parletto-demo-42`. Alice owns the "Sample Organization". `bob@`, `charlie@` and `diana@example.com` use the same password. You can also sign up with a new account.

In development, uploads are stored on local disk and served by the app, so avatars, organization icons and attachments display without any extra setup. Background jobs (link previews, poll closes) run inside the web process with Active Job's in-memory `async` adapter, so there is no separate job runner to start. Jobs still waiting when you stop `bin/dev` are dropped. Emails such as password resets and invitations are not sent: each one is written to a file in `tmp/mail/`, named after the recipient, so you can open the reset link from there.

Development needs no credentials file or key. The repository ships none, and without `config/credentials/development.yml.enc` the app reads empty credentials and uses the defaults above. To try R2 storage, SMTP or a tunnel host locally, run `bin/rails credentials:edit --environment development` and add the keys you need from `config/credentials.example.yml`. That creates `config/credentials/development.yml.enc` and `config/credentials/development.key`, which `.gitignore` keeps out of commits.

> If `localhost.pem` and `localhost-key.pem` exist in the project root, Puma serves HTTPS on port 3000 instead. This is only needed for the CDN signed-cookie flow. See [DEPLOYMENT.md](DEPLOYMENT.md#local-https-and-cloudflare-tunnel-optional).

### Everyday commands

```bash
bin/rails test           # Ruby tests
npm test                 # Jest tests for the React code
npm run typecheck        # TypeScript
npm run lint             # ESLint
bin/rubocop              # Ruby style
bin/ci                   # the full CI suite (style, security scans, tests)
bin/ci-pg                # Rails tests on a throwaway PostgreSQL 16 (needs Docker)
bin/rails db:reset       # drop, recreate and reseed the development database
```

## Self-host with Docker

The `Dockerfile` builds a production image. The image runs Rails behind [Thruster](https://github.com/basecamp/thruster), which serves HTTP on port 80. If you give it a domain, it also serves HTTPS on port 443 with an automatic Let's Encrypt certificate. When the container starts, `bin/docker-entrypoint` runs `bin/rails db:prepare`, which creates or migrates the SQLite databases. You don't need Ruby or Node on the server, only Docker.

### Quick start with Docker Compose

There are two ways to get the image: pull the prebuilt one, as below, or [build it from source](#build-the-image-from-source) in a clone of this repository, which needs no registry access and works on any architecture.

A prebuilt `linux/amd64` image is published to `ghcr.io/grafficmedia/parletto-core`, so you only need the compose file and the example settings. Fetch both from the release tag, so they match the image:

```bash
mkdir parletto && cd parletto
curl -fsSL -O https://raw.githubusercontent.com/grafficmedia/parletto-core/v0.1.2/docker-compose.yml
curl -fsSL -o .env https://raw.githubusercontent.com/grafficmedia/parletto-core/v0.1.2/.env.example
echo "SECRET_KEY_BASE=$(openssl rand -hex 64)" >> .env
docker compose up -d
```

On an arm64 host (an Apple Silicon Mac or an ARM server), also run this before `docker compose up -d`:

```bash
echo "DOCKER_DEFAULT_PLATFORM=linux/amd64" >> .env
```

Without it, Compose finds no arm64 image to pull, falls back to building one, and stops with `failed to read dockerfile: open Dockerfile: no such file or directory`. With it, Compose pulls the amd64 image and Docker runs it under emulation. This works, but the app is slower than a native image, and the first boot can take a few minutes. For a native arm64 image, build from source as shown below and leave this line out of `.env`.

This runs the `latest` image, which is the newest release (v0.1.2). To stay on a specific release, set `image:` in `docker-compose.yml` to a version tag such as `ghcr.io/grafficmedia/parletto-core:v0.1.2`.

> **Release or `main`?** This README is from `main`, which has features that v0.1.2 does not have yet: `PARLETTO_SIGNUP`, the `SMTP_*` variables, `bin/rails parletto:reset_password` and the "Copy link" button for pending invitations. Sections that describe them are marked **Not in v0.1.2**. The v0.1.2 image ignores those variables without any warning and does not have the command. To use them before the next release, build from source on `main` as shown below. To read the docs for exactly the version you run, open the [README at that tag](https://github.com/grafficmedia/parletto-core/blob/v0.1.2/README.md).

If `docker compose up -d` stops with `unauthorized` or `denied` while pulling the image, or with `failed to read dockerfile`, build from source instead.

#### Build the image from source

Build from source on an arm64 host, when the prebuilt image can't be pulled, or to get the features that are on `main` but not yet released. Create `.env` in a clone of this repository and build the image there. The clone's `.env.example` is the one from `main`, with the newer settings:

```bash
git clone https://github.com/grafficmedia/parletto-core.git
cd parletto-core
cp .env.example .env
echo "SECRET_KEY_BASE=$(openssl rand -hex 64)" >> .env
docker compose up -d --build
```

The image you build is tagged with the `image:` name from `docker-compose.yml` (`ghcr.io/grafficmedia/parletto-core:latest`), so `docker compose pull` would replace it with the published release. Every source build on the host writes that same tag, whichever clone or `-p` project builds it, so the newest build takes it over from the others. For a second install on the same host, such as staging or an upgrade rehearsal, set `PARLETTO_IMAGE=parletto-core:<name>` in that install's `.env` (for example `parletto-core:staging`) so its builds get their own tag. **Not in v0.1.2:** the v0.1.2 `docker-compose.yml` ignores `PARLETTO_IMAGE`. To upgrade a source build, use `git pull` and `docker compose up -d --build` instead. The build hides npm's warnings. If you still see `npm WARN EBADENGINE` lines, they come from Debian's Node 20 in the build stage and are harmless.

#### Open it and set it up

These steps are the same for the prebuilt image and a source build. Without `.env`, Compose stops with `env file .env not found`. To use a different port, set `PARLETTO_PORT`, either for one command (`PARLETTO_PORT=8080 docker compose up -d --build`) or as a line in `.env` so it sticks. Port 3000 is also what `bin/dev` uses, so pick another port if you run both.

Open http://localhost:3000 (or the `PARLETTO_PORT` you chose). A fresh database has no accounts, so every page leads to "Set up Parletto" (see [Your first 10 minutes](#your-first-10-minutes)). The SQLite databases and uploaded files live in the `parletto_storage` volume, so they survive `docker compose down` and image rebuilds. Compose prefixes the volume with the project name, which defaults to the directory name, so the Docker volume is `parletto_parletto_storage` in the `parletto/` directory above and `parletto-core_parletto_storage` in a clone. Run `docker volume ls` to find it. `.env.example` sets `DISABLE_SSL=true` so the app works over plain HTTP on localhost. On a real server, delete that line and serve HTTPS (see [TLS](DEPLOYMENT.md#tls)). Without R2 credentials, uploaded avatars, organization icons and attachments are stored in the same volume and served by the app (see below). After the first boot, [check your install](#check-your-install).

**Not in v0.1.2.** The rest of this paragraph describes `main`. On v0.1.2, email works only through an `smtp` section in encrypted credentials (see [step 2](#2-create-production-credentials)). The `SMTP_*` variables are ignored, and without credentials sending an invitation fails with an error. There is no "Copy link" button and no command to reset a password.

Owners can also share one invite link for everyone instead of inviting each email: Organization Settings → Members → "Invite links" creates a link that expires after 1 day, 7 days, 30 days or never, with an optional maximum number of uses. Copy it when it is created: only a digest of it is stored, so it is shown once. The list shows each link's uses and revokes it. Anyone opening the link while signed in joins the organization with one click (a member just lands in it). Signed out, they sign up through the link, or log in and come back to it, and join. With `PARLETTO_SIGNUP=invite_only` a valid invite link counts as an invitation for sign-up, whatever the email. A revoked, expired or used-up link says "This invite link is no longer valid".

Email is optional. Without it, Parletto does not send invitation or password-reset emails: the members page tells you to share the sign-up link with people you invite ("Copy link" on each pending invitation copies it again later), and the forgot-password screen says email is not configured and to ask the person who runs the server. That person can [reset the password](#reset-a-users-password) from the command line. To send email, uncomment the `SMTP_*` lines in `.env` and run `docker compose up -d` (`docker compose restart` does not reload `.env`; see [Email (SMTP)](DEPLOYMENT.md#email-smtp)).

`public/robots.txt` asks search engines not to crawl the instance, so its login and signup pages stay out of search results. To allow crawling, change the file in a fork or mount your own over `/rails/public/robots.txt`.

#### Your first 10 minutes

**Not in v0.1.2**, where you sign up and then create the organization on the next page.

1. **Create the admin and the workspace.** On a fresh install every page leads to "Set up Parletto". Enter a workspace name and your account. You become the owner of that workspace and the server's first account (with `PARLETTO_SIGNUP=invite_only`, the one that can always create organizations), and you land in the workspace. Once an account exists the page is the normal sign-up, so do this before you share the address.
2. **Invite people.** Organization Settings → Members: invite by email, or create an invite link (above). Without email, copy each invitation's link and send it yourself.
3. **Create channels.** Every workspace starts with #general. "Create a channel" in the workspace's "Get started" card adds more (it also has "Invite your team"). Organization Settings → Default channels picks the ones new members join.
4. **Set up mail**, so invitations and password resets reach people: set `SMTP_ADDRESS`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `SMTP_FROM` and `ACTION_MAILER_HOST` in `.env` (see [Environment variables](#environment-variables)), then `docker compose up -d`. Any SMTP service works. For Resend, that is `SMTP_ADDRESS=smtp.resend.com`, `SMTP_USERNAME=resend` and an API key as `SMTP_PASSWORD`, sending from a domain verified in Resend.
5. **Set up backups.** Everything lives in the storage volume: copy it on a schedule as in [Back up and restore](#back-up-and-restore), and try a restore once.

Then [check your install](#check-your-install).

### Check your install

**Not in v0.1.2.** `docker compose exec web bin/rails parletto:doctor` (`docker exec parletto ...` with `docker run`) checks the credentials, the host in invitation and reset links (`ACTION_MAILER_HOST`), email, whether HTTPS and Web Push are set up, the storage volume and free space, the R2 bucket if you use one, pending migrations, the SQLite databases and the background jobs. It prints OK, WARN or FAIL with a fix for each, changes nothing and sends no email. It exits non-zero when something FAILs, so a script or monitor can run it. On a fresh quick start, Mail, Host and HTTPS are warnings: without SMTP no email is sent, the links Parletto shows in the app use the address you opened it at, and `DISABLE_SSL=true` is fine on http://localhost but turns off notifications when Parletto is closed. Set `ACTION_MAILER_HOST` to that address when you set up email, or Host becomes a FAIL. In production with HTTPS on, a second Push line opens a connection (no request) to port 443 of the Google, Mozilla and Apple push services and WARNs, never FAILs, naming any it can't reach; set `PARLETTO_DOCTOR_OFFLINE=1` to skip it on an offline or air-gapped server.

### Upgrade

Images are published only for releases. Each one is tagged with its version (for example `v1.2.0`) and `sha-<commit>`, and `latest` points at the newest release, so you can pin `image:` in `docker-compose.yml` to a version.

**Versioning:** `vX.Y.Z` tags are stable releases and `latest` is the newest of them. Read [CHANGELOG.md](CHANGELOG.md) or the [releases page](https://github.com/grafficmedia/parletto-core/releases) for what changed before you pull.

Run these from the directory that holds `docker-compose.yml`.

1. **Back up.** Run `bin/backup` (see [Back up and restore](#back-up-and-restore)). It copies every database and the uploads stored on local disk into `backups/<YYYYMMDD-HHMMSS>/` while the app keeps running. Uploads stored in R2 are not in the volume. Back those up separately.

   If you build from source, do step 2's `git fetch --tags` and `git checkout` first and then run `bin/backup`. Checking out the new code doesn't touch the running app, which keeps its image until you build and start the new one. On v0.1.2 and earlier this is the only way to run `bin/backup` in a clone: those releases don't have it. Don't download it into `bin/` as shown for compose-only installs, because `git checkout` then stops with `The following untracked working tree files would be overwritten by checkout: bin/backup bin/restore`. If that happened, delete the two files and run the checkout again; the new version brings them.

2. **Get the new version.** With the prebuilt image, run `docker compose pull`. If you pinned `image:` (or `PARLETTO_IMAGE` in `.env`) to a version, change the tag first. If you build from source, check out the new version and build it:

   ```bash
   git fetch --tags
   git checkout vX.Y.Z    # a release, or: git switch main && git pull
   docker compose build
   ```

   A plain `git pull` stops with `You are not currently on a branch` once you have checked out a tag, which is also where rolling back leaves you. If `git checkout` stops with `Your local changes to the following files would be overwritten by checkout: docker-compose.yml`, you edited the compose file (for example its ports or the credentials mount), and the new version changes it too. Move your changes into a `docker-compose.override.yml` next to it, as [DEPLOYMENT.md](DEPLOYMENT.md#docker-compose) shows, then run `git checkout -- docker-compose.yml` and the checkout again. `git diff docker-compose.yml` shows what you changed. `backups/` is in `.dockerignore`, so the backups are not copied into the image. Releases up to v0.1.2 do not ignore it yet, so an image built from one of those tags (for example when you roll back) contains `backups/`. Don't push that image anywhere.

   If the build stops at `npm ci` with a network error such as `ERR_SOCKET_TIMEOUT`, run `docker compose build` again. The running app is untouched until step 3.

   `docker compose build` replaces the image tag this install uses (`PARLETTO_IMAGE` if `.env` sets it, otherwise `ghcr.io/grafficmedia/parletto-core:latest`). To rehearse an upgrade next to a running install, do it in a second clone with its own `PARLETTO_IMAGE` and `-p` project name, so neither the running install's image nor its volume is touched.

3. **Start it.** Run `docker compose up -d`. When the new container starts, `bin/rails db:prepare` applies any pending migrations before the server boots.

4. **Check the logs.** Run `docker compose logs web`. Each migration prints `Migrating to <Name> (<version>)` and then `== <version> <Name>: migrated`, and `Server started` follows once they are done. `docker compose ps` should show the container as `healthy` within a minute. Restarting later does not run them again. If a migration fails, the error is in the same log and the container keeps restarting without serving requests. Roll back as below and open an issue with the log.

   Upgrading from v0.1.2 or earlier runs a one-time backfill that links files already posted in messages to those messages, so the channel checks on files apply to them. It prints a count such as `Relinked 6 attachments in 3 rich texts (0 attachments matched no file)`. "Matched no file" counts attachments whose file could not be found in the message's organization (for example, it was deleted). They are left unchanged. Afterwards, files in private channels and DMs open only for that channel's members. The same upgrade also prints `Renamed N duplicate channel names` (channel names become unique per organization, so a later duplicate becomes, for example, "Design (2)") and `Backfilled plain text for N messages` (for message search). The [CHANGELOG](CHANGELOG.md) has the details.

5. **Check the install.** Run `docker compose exec web bin/rails parletto:doctor` (see [Check your install](#check-your-install)). Migrations should be `OK` and nothing should FAIL.

**Roll back** by restoring the backup and starting the old version. Anything written after the backup, such as new messages, is lost. Files uploaded since then stay in the volume, but nothing links to them. Replace `20250101-120000` with your backup. `--no-start` leaves the app stopped, so the new version never opens the restored databases:

```bash
bin/restore --no-start backups/20250101-120000
```

Then set `image:` (or `PARLETTO_IMAGE` in `.env`) back to the previous version tag (or `git checkout` the previous tag and run `docker compose build`) and run `docker compose up -d`. Start it only once the old image is in place: if `docker compose build` fails, the image tag still holds the new version, and `docker compose up -d` would start it and migrate the restored databases again. Run the build again until it succeeds. Checking out v0.1.2 or earlier also removes `bin/backup` and `bin/restore` from the clone until you upgrade again. A source build is now on a tag, so upgrade it again with `git checkout` as in step 2, not `git pull`. The rebuilt old version takes over the image tag, so anything else on the host that runs the same tag without `--build` gets it too. `docker compose pull` would replace it with the published release. Releases up to v0.1.2 ignore `PARLETTO_IMAGE` and always tag their build `ghcr.io/grafficmedia/parletto-core:latest`, so when you roll a second install back to one of them, change `image:` in its `docker-compose.yml` after the `git checkout`.

### Back up and restore

Run these from the directory that holds `docker-compose.yml`. They need only bash, tar and Docker Compose on the host:

```bash
bin/backup                                 # while the app is running
bin/backup --archive                       # the same, as one backups/<time>.tar.gz file
bin/restore backups/20250101-120000        # stops the app, restores, starts it again
bin/restore backups/20250101-120000.tar.gz # restores an archive the same way
```

To back up every night at 3:00 and keep the newest 30, add this line to the crontab (`crontab -e`) of a user who can run `docker`, with your install's directory:

```
0 3 * * * cd /srv/parletto && bin/backup --keep 30
```

`bin/backup` makes a consistent copy of each database (`production.sqlite3`, plus the cache, queue and cable databases) with SQLite's `.backup` inside the container, copies them and the uploads stored on local disk into `backups/<YYYYMMDD-HHMMSS>/`, and prints the backup's size and path. With `--archive` it packs that directory into one file, `backups/<YYYYMMDD-HHMMSS>.tar.gz`, which is easier to copy off the server (`--archive --keep 30` works in the cron line too). If any step fails it exits non-zero and keeps nothing. `--keep N` then deletes all but the newest N backups, counting directories and archives together; without it every backup is kept. It only ever deletes directories and `.tar.gz` files named like a backup. `BACKUP_DIR=/mnt/backups bin/backup` writes somewhere else. Uploads stored in R2 are not in the volume. Back those up separately, and keep copies of the backups off the server.

`bin/restore` takes a backup directory or an archive from `--archive`, which it unpacks next to itself and deletes again when it is done. It asks you to type `restore` first (`--yes` skips that, for scripts) and refuses a backup that has no SQLite `production.sqlite3`. It stops the app, replaces the databases in the volume with the backup's, copies the backed-up uploads back in, gives the files to the app's `rails` user and starts the app, waiting until it is healthy. Anything written since the backup is lost. It also restores a `storage-<time>` copy of the whole volume made by the manual steps of earlier versions.

**Not in v0.1.2.** Both scripts are on `main`. In a clone of `main` they are in `bin/`. A clone still on v0.1.2 gets them by checking out the new version, as in [Upgrade](#upgrade) step 1; don't download them into it. If you only downloaded `docker-compose.yml`, put them next to it:

```bash
mkdir -p bin
curl -fsSL -o bin/backup https://raw.githubusercontent.com/grafficmedia/parletto-core/main/bin/backup
curl -fsSL -o bin/restore https://raw.githubusercontent.com/grafficmedia/parletto-core/main/bin/restore
chmod +x bin/backup bin/restore
```

[DEPLOYMENT.md](DEPLOYMENT.md#backups) covers what else to back up.

Organization owners can also export an organization as JSON from Settings → Details: its members, its user groups, its channels, and the messages the owner can read (public channels, plus private channels and DMs they are in), with uploads linked by URL rather than included and polls left out.

### Reset a user's password

**Not in v0.1.2.** This command is on `main` and ships in the next release. On v0.1.2 it fails with `Don't know how to build task 'parletto:reset_password'`.

Without SMTP, people who forget their password cannot reset it themselves. Run this from the directory that holds `docker-compose.yml`, with their email address:

```bash
docker compose exec web bin/rails parletto:reset_password EMAIL=ana@example.com
```

It signs that user out of every session and prints a one-time link to choose a new password. Send them the link. It expires in 15 minutes and stops working once used. You never see or type the new password, so it stays out of your shell history. If no user has that email, the command says so and exits with status 1.

The link uses `ACTION_MAILER_HOST` from `.env`. If that is not set, the command warns you. In that case set the address people open in their browser, for example `docker compose exec web bin/rails parletto:reset_password EMAIL=ana@example.com BASE_URL=http://localhost:3000`. With `docker run`, use `docker exec parletto bin/rails parletto:reset_password EMAIL=...`.

### Import from Slack

**Not in v0.1.2.** Teams moving from Slack can import a workspace export's public channels, members, messages, threads and reactions into an existing organization with `bin/rails "parletto:import:slack[ORG_SLUG,/path/to/export]"`. See [docs/slack-import.md](docs/slack-import.md).

### Import a Parletto export

**Not in v0.1.2.** To move an organization between servers, for example from app.parletto.com to your own, download its export as an owner (Settings → Details → "Download export (JSON)"), create the organization on the new server, copy the file there (with Docker, `docker compose cp parletto-acme-2026-10-28.json web:/tmp/`) and run:

```bash
docker compose exec web bin/rails "parletto:import:parletto[acme,/tmp/parletto-acme-2026-10-28.json]"
```

Members are matched by email. Anyone without an account gets one with their exported name and a random password, no email is sent, and the command lists them so you can invite them or send a link from `parletto:reset_password`. Exported owners join as members unless you add `IMPORT_KEEP_OWNERS=1`; the command lists them either way. Someone who is already a member keeps their role. Channels are reused by name (ignoring case) or created as public or private with their description, private channels and DMs keep their members, and messages keep their text, author, time, thread, reactions and pin. Messages by people who are no longer members post as one "Parletto import" user that can't sign in. Uploads are not in the export, so attachments are counted and skipped. Custom emoji come with their images; one whose name the organization already uses is left as it is, and one with a missing or invalid image is counted and skipped. Nobody is notified, imported channels are marked read, and running it again creates nothing new. An export from a newer Parletto version than the server is refused: upgrade first. The organization's audit log records "Parletto import imported data into the organization" with counts of what was created; a refused import records nothing.

### Incoming webhooks

**Not in v0.1.2.** Scripts, CI and monitoring can post into a channel. An organization owner opens Settings → Integrations → "Incoming webhooks", clicks "New webhook", names it and picks one of their channels. The URL is shown once: copy it then, because only a digest of its token is stored. Post JSON with a `text` field (Slack's field name):

```bash
curl -X POST -H "Content-Type: application/json" \
  -d '{"text": "Deployed v1.2 to production"}' \
  https://parletto.example.com/hooks/YOUR_TOKEN
```

The message shows the webhook's name with an APP badge. The text is plain (HTML shows as typed), up to 4,000 characters, and mentions such as `@channel` notify nobody. A success is `201` with `{"ok": true, "message_id": ...}`. A revoked or unknown URL, or an archived or deleted channel, is `404`; blank or too long text is `422`; a body over 16 KB is `413`; more than 30 posts a minute to one webhook is `429`. "Revoke" stops a URL at once. Keep the URL secret: anyone with it can post to the channel. The audit log records who created or deleted each webhook, with its name and channel but never its URL.

Slack-format payloads work too, so tools that post to a Slack incoming webhook (GitHub Actions notifiers, Grafana, Sentry, Uptime Kuma, scripts) can point at the Parletto URL unchanged: a JSON body or a form with a `payload=<json>` field; `<https://…|label>` links become links (http and https only); without `text`, the text of section blocks and attachments (`pretext`, `text` or `fallback`) is posted; everything else (`username`, `icon_emoji`, `<!channel>`…) is ignored or shown as typed, and nobody is notified. A `payload=` form or an `Accept: text/plain` request gets Slack's plain `ok` with `200` instead of the JSON `201`.

### Outgoing webhooks

**Not in v0.1.2.** To have new messages pushed to your server instead of polling, an owner creates an outgoing webhook in Settings → Integrations → "Outgoing webhooks", with an https URL, one or more public channels and optional trigger words. Each new message there is POSTed as a Slack-format form with the webhook's token, and a `{"text": "..."}` answer is posted back as its reply. See [Outgoing webhooks in docs/bots-api.md](docs/bots-api.md#outgoing-webhooks).

### Bots and the API

**Not in v0.1.2.** For scripts and bots that also read messages, reply in threads, react or edit and delete their own messages, an owner creates a bot in Settings → Integrations → "Webhooks and bots", copies its token (shown once) and adds the bot to channels. Requests send `Authorization: Bearer <token>` and `Accept: application/json` to `/api/v1`, and the bot sees only the channels it was added to and the DMs people open with it. People in those channels can @mention it, and the API marks those messages with `mentions_bot`. See [docs/bots-api.md](docs/bots-api.md) for every endpoint, with curl examples.

### Two-factor sign-in

**Not in v0.1.2.** People turn on two-factor sign-in with an authenticator app in Settings → About Me and get 10 one-time recovery codes. Someone who lost both their app and all their recovery codes can't sign in, and an organization owner can't turn it off for them, because an account can belong to several organizations. Whoever runs the server can, from the directory that holds `docker-compose.yml`:

```bash
docker compose exec web bin/rails "parletto:two_factor:reset[ana@example.com]"
```

With `docker run`, use `docker exec -it parletto bin/rails "parletto:two_factor:reset[ana@example.com]"`. The email is matched ignoring case, like sign-in. It turns two-factor sign-in off and removes the recovery codes, so they sign in with just their password and can set it up again. If no user has that email, or it is already off, the command says so and exits with status 1. Anyone who knows the password gets in after this, so first check that the request really comes from that person, out of band (a call, or in person), not just from an email asking for it.

An owner can make it mandatory for an organization: Organization Settings → Details → "Require two-factor sign-in for all members". They must have it on themselves first. From then on, members and guests without it see only a "Set up two-factor sign-in to continue" page in that organization until they turn it on, then go back to where they were; the API answers them `403` with `"code": "two_factor_required"`. Their other organizations, Settings → About Me, "Download my data" and logging out still work, and bot tokens are not affected. The audit log records who turned it on or off. Organization Settings → Audit log can be narrowed to one kind of event (Security shows the requirement and members' two-factor and password changes) and to one member, and the address keeps the filters (`?kind=security&actor_id=12`) so the view can be shared with another owner. A member locked out of it is helped with the same command above.

### Notifications when Parletto is closed

**Not in v0.1.2.** Settings → Notifications has "Notify me on this device when Parletto is closed", which subscribes that browser to Web Push. A subscribed device gets a notification for a DM, an @mention, @channel or @here, a user group mention or one of the member's notification keywords, but only while the member has no Parletto tab open (no live connection); with a tab open they get the in-app notification instead. The in-app rules apply: never for their own message, nothing while notifications are paused, nothing from a muted channel except a direct @name, nothing from a DM set to "Only mentions" or muted, and guests only for channels they are in. Bots never get one. A reply in a thread also pushes to the thread's participants: the person who wrote the thread's first message and everyone who wrote a reply still in it, except the reply's author and anyone who muted the thread. Members who only got the thread's unread badge, without ever writing in it, get none, and the channel's notification level doesn't stop it; thread notifications replace each other per thread and open the reply in its thread. The notification shows the DM's sender or the channel's name and up to 140 characters of the message as plain text, and clicking it opens the message; a new one from the same channel replaces the previous one. Only devices still signed in get pushes: when a session is signed out, or expires after 30 days without use, its device is unsubscribed (by the daily cleanup, or at the next push), so a lost laptop stops getting message previews. A device the push service no longer knows (404 or 410) is unsubscribed too; other failures are logged and never hold up the message itself.

Web Push needs HTTPS (http://localhost is fine for trying it) and a browser that supports push. Otherwise the setting says "Needs HTTPS and a browser that supports push". Pushes don't go straight to the device: the server sends them to the browser vendor's push service (Google for Chrome, Mozilla for Firefox, Apple for Safari), and that service delivers them, so your server must be able to reach it. The payload is encrypted for the browser, so the push service can't read it. The VAPID key that signs them comes from the `web_push` credentials (`vapid_public_key` and `vapid_private_key`) when set. Otherwise it is derived from `SECRET_KEY_BASE`, so no new variables are needed. Changing `SECRET_KEY_BASE` means everyone turns it on again. The service worker is served at `/service-worker.js` with `Cache-Control: no-cache`. If a CDN such as Cloudflare sits in front of Parletto, don't let it cache that file for long. If the setting says it is unavailable, the HTTPS and Push lines of [`parletto:doctor`](#check-your-install) say whether HTTPS is enforced and where the VAPID key comes from, and FAIL when a `web_push` credentials value is not a valid key. If pushes never arrive, the second Push line says whether the server can reach each push service; one behind a firewall or proxy needs outbound HTTPS to `fcm.googleapis.com`, `updates.push.services.mozilla.com` and `web.push.apple.com`.

To confirm the whole path works, including the browser's permission, the service worker, the push service and the encryption, which `parletto:doctor` can't check from the server, turn the setting on and click "Send a test notification" below it once doctor says HTTPS and Push are OK. That device alone gets a "Test notification from <organization>" right away, even with the tab closed. If the push service no longer knows the device, it is unsubscribed and the page says to turn the switch off and on again; any other refusal shows the push service's HTTP status. It is limited to 5 tests a minute per person.

### Audit log

**Not in v0.1.2.** Owners can download the audit log from Organization Settings → Audit log → "Download CSV", with the page's Kind, Member, From and To filters applied (`GET /api/v1/audit_events.csv`, owners' sessions only, newest first, at most the 50,000 newest matching events); the columns are the time in UTC, the actor's name and email, the action key, the target and the metadata as JSON. The page, `GET /api/v1/audit_events` and the CSV can be filtered by kind, member and a date range (`?from=2026-10-01&to=2026-10-31`, whole days in UTC, inclusive, either alone), so a compliance review can pull one month, even one older than the 50,000 newest events. Each download is itself recorded in the log as "downloaded the audit log as CSV (N rows)" with the filters that were set, after its own rows are read, so it shows up in the next download rather than its own. When a member deletes their account, each of their organizations logs "<name> left by deleting their account" under Membership, keeping the name and role they had (`member_left` with `{ "account_deleted": true, "name": ..., "role": ... }`), while their other events show "Deleted user". Invite links are logged under Membership as well: who created each one, with its expiry and maximum uses ("created a join link (expires in 7 days, up to 10 uses)"), and who revoked it, with how many times it was used, but never the link itself. Adding someone (a person or a bot) to a private channel, removing them and leaving it are recorded too ("added Alice to #finance", "removed Alice from #finance", "left #finance", under the Channels kind) with who did it, so an owner can see who gave a person access to a private channel and when; public channels and DMs are not recorded. An owner deleting someone else's message is logged under Channels ("deleted a message by Bob in #general", "in a direct message", or "deleted an app message in #deploys"), never with the message's content, while people deleting their own messages are not. Unarchiving a channel ("unarchived #old-project", under Channels) and rescinding a pending invitation ("rescinded the invitation for alice@example.com", under Membership, with the invited email and role) are logged alongside archiving and inviting, so an owner can see who brought a channel back or withdrew an invitation. Renaming the organization ("renamed the organization from "Acme" to "Acme Corp"") and uploading a new icon ("changed the organization icon") are logged under Settings, with the old and new name but never the image. Renaming a channel and turning "only owners can post" on or off are logged under Channels ("renamed #plans to #launch", "made #news owners-only for posting", "let everyone post in #news", both on one row when changed together), so changes to who can speak where are traceable; editing only the description, and DMs, are not recorded.

### Deleting an account

**Not in v0.1.2.** People delete their own account from Settings → About Me → "Delete account", after entering their password. The account is anonymized rather than removed, so conversations stay readable. Their name becomes "Deleted user", and their email, photo and description are removed. They are signed out everywhere, removed from every organization and channel, and the invitations they sent that are still pending are rescinded. Their messages, thread replies, reactions, polls, pins and files stay, shown as "Deleted user", and existing DMs with them stay open. They can no longer sign in, and the email address is free to sign up again. Someone who is the only owner of an organization with other members must first make another member an owner or remove the other members. An organization they are the only member of is deleted with the account. The audit log of every other organization they were in keeps a "left by deleting their account" line under the name they had.

### Manual setup with `docker run`

These steps build and run the image by hand and add encrypted credentials for SMTP and Cloudflare R2. Use them on a production server, or carry the same settings over to `docker-compose.yml`.

### 1. Build the image

```bash
git clone https://github.com/grafficmedia/parletto-core.git
cd parletto-core
docker build -t parletto .
```

The image targets the architecture of the machine that builds it. If you build on an Apple Silicon Mac and deploy to an x86 server, add `--platform linux/amd64`.

### 2. Create production credentials

Production secrets are stored in an encrypted Rails credentials file, which is read using the `RAILS_MASTER_KEY`. Write the plain settings to a file outside the repository, then let the image encrypt it:

```bash
mkdir -p ~/parletto-secrets
cat > ~/parletto-secrets/production.yml <<EOF
secret_key_base: $(openssl rand -hex 64)
asset_cookie:
  secret: $(openssl rand -hex 32)
r2:
  access_key_id: YOUR_R2_ACCESS_KEY_ID
  secret_access_key: YOUR_R2_SECRET_ACCESS_KEY
  bucket: your-bucket-name
  endpoint: https://YOUR_ACCOUNT_ID.r2.cloudflarestorage.com
EOF

docker run --rm --user 0 -v ~/parletto-secrets:/secrets \
  -e SECRET_KEY_BASE_DUMMY=1 -e HOST_IDS="$(id -u):$(id -g)" --entrypoint bash parletto -c '
    EDITOR="cp /secrets/production.yml" bin/rails credentials:edit --environment production > /dev/null &&
    cp config/credentials/production.yml.enc config/credentials/production.key /secrets/ &&
    chown "$HOST_IDS" /secrets/production.* && chmod 644 /secrets/production.yml.enc'

rm ~/parletto-secrets/production.yml   # remove the plaintext copy
```

You now have `production.yml.enc`, the encrypted settings, and `production.key`, the master key. Back up both and keep the key private. To change settings later, write a new `production.yml` and rerun the `docker run` command. You can add SMTP settings for invitation and password-reset emails the same way, or, on `main` (not in v0.1.2), set the `SMTP_*` environment variables instead (see [DEPLOYMENT.md](DEPLOYMENT.md#email-smtp)). `config/credentials.example.yml` lists every key.

Keep these files out of the repository directory. `.dockerignore` excludes `config/master.key` and `config/credentials/*.key`, so a key left there is not copied into images you build, but it is still easy to leak by other means, such as a backup or a copied directory.

#### Cloudflare R2 is optional

In production, Active Storage uses the `r2` service when the credentials contain `r2.bucket`, and local disk in `/rails/storage` when they don't (`config/environments/production.rb`). Everything works either way. On local disk, the app serves uploaded files (avatars, organization icons, attachments) itself at `/uploads/...`, and only to signed-in members of the file's organization. With placeholder `r2` values like the ones above, uploads fail, so remove the `r2` section if you don't have a bucket. To store uploads in R2 and serve them from a CDN instead:

- Create an R2 bucket and API token ([docs/r2-setup.md](docs/r2-setup.md)), and put the real values in the `r2` section.
- Deploy the asset Worker in `workers/asset-auth` and set `asset_cookie.secret`, `asset_cookie.cdn_host` and `asset_cookie.domain`. With `cdn_host` set, upload URLs point at that CDN host. Without it, the app serves the files itself.

[DEPLOYMENT.md](DEPLOYMENT.md#file-uploads-local-disk-or-cloudflare-r2) covers both steps.

### 3. Run it

Everything Parletto stores lives in `/rails/storage` inside the container. That includes the SQLite databases (`production.sqlite3`, plus the cache, queue and cable databases) and Thruster's TLS certificates. Mount a named volume there, or your data is lost when the container is replaced.

On a server with a DNS name pointing at it:

```bash
docker run -d --name parletto --restart unless-stopped \
  -p 80:80 -p 443:443 \
  -v parletto_storage:/rails/storage \
  -v ~/parletto-secrets/production.yml.enc:/rails/config/credentials/production.yml.enc:ro \
  -e RAILS_MASTER_KEY="$(cat ~/parletto-secrets/production.key)" \
  -e TLS_DOMAIN=chat.example.com \
  -e ACTION_MAILER_HOST=chat.example.com \
  -e SOLID_QUEUE_IN_PUMA=true \
  parletto
```

Keep `-e SOLID_QUEUE_IN_PUMA=true`. It starts the job runner, which closes polls, fetches link previews, sends password-reset emails, delivers reminders and "Send later" messages and deletes abandoned uploads. If you leave it out, run `bin/jobs` in a second container instead (see [Background jobs](DEPLOYMENT.md#background-jobs-required)).

Open `https://chat.example.com` and set up the admin and workspace (see [Your first 10 minutes](#your-first-10-minutes)). A fresh production database has no accounts. The demo users exist only in development.

Production forces HTTPS, so sign-in redirects to `https://` even when you start on plain HTTP. To try the image on your own machine without a domain, either add `-e DISABLE_SSL=true -p 3000:80` and open http://localhost:3000 (as the Compose quick start does), or put a local TLS proxy in front of it. [Caddy](https://caddyserver.com/) works with one command:

```bash
docker network create parletto
docker run -d --name parletto --network parletto \
  -v parletto_storage:/rails/storage \
  -v ~/parletto-secrets/production.yml.enc:/rails/config/credentials/production.yml.enc:ro \
  -e RAILS_MASTER_KEY="$(cat ~/parletto-secrets/production.key)" -e SOLID_QUEUE_IN_PUMA=true \
  parletto
docker run -d --name parletto-tls --network parletto -p 8443:8443 caddy:2 \
  caddy reverse-proxy --from https://localhost:8443 --to parletto:80 --internal-certs
```

Open https://localhost:8443 and accept the browser warning about Caddy's self-signed certificate.

### Environment variables

| Variable | Required | What it does |
| --- | --- | --- |
| `RAILS_MASTER_KEY` | With credentials | Decrypts `config/credentials/production.yml.enc`. Use the contents of `production.key` from step 2. |
| `SECRET_KEY_BASE` | Without credentials | Signs sessions and cookies, and (without `active_record_encryption` credentials) derives the key that encrypts two-factor sign-in secrets. It overrides `secret_key_base` in the credentials. Keep it stable, because changing it signs everyone out and members with two-factor sign-in on must use a recovery code and set it up again. |
| `DISABLE_SSL` | No | Set to `true` to stop forcing HTTPS. Use it only for a trial on http://localhost or behind a proxy that serves the app over plain HTTP. |
| `TLS_DOMAIN` | Recommended | Domain(s) Thruster gets a Let's Encrypt certificate for. Leave it unset if a reverse proxy in front of the container terminates TLS. |
| `SOLID_QUEUE_IN_PUMA` | Yes, or run `bin/jobs` | Set to `true` to run the job runner inside the web process, as `docker-compose.yml` already does. Otherwise run `bin/jobs` in a second container with the same volume. Without a job runner, polls never close or post results, link previews never appear, password-reset emails are not sent, reminders and "Send later" messages never arrive, and abandoned uploads are never deleted. See [DEPLOYMENT.md](DEPLOYMENT.md#background-jobs-required). |
| `ACTION_MAILER_HOST` | For email | Host used in links in invitation and password-reset emails. Defaults to `example.com`. |
| `SMTP_ADDRESS` | For email | **Not in v0.1.2** (on v0.1.2, use the `smtp` credentials). SMTP server, for example `smtp.example.com`. Without it (or an `smtp` section in the credentials), no email is sent. |
| `SMTP_PORT` | No | **Not in v0.1.2.** Defaults to `587`. STARTTLS is used when the server offers it. |
| `SMTP_USERNAME` / `SMTP_PASSWORD` | For email | **Not in v0.1.2.** SMTP login. Leave unset for a relay that needs none. |
| `SMTP_AUTHENTICATION` | No | **Not in v0.1.2.** `plain` (default when a user name is set), `login` or `cram_md5`. |
| `SMTP_FROM` | For email | **Not in v0.1.2.** Sender address for all emails. Defaults to `noreply@example.com`. |
| `PARLETTO_SIGNUP` | No | **Not in v0.1.2**, which ignores it and leaves sign-up open. `open` (default) lets anyone sign up and create organizations. `invite_only` allows the first account, then only people with a pending invitation for their email (from the link in the invitation) or a valid invite link from Organization Settings → Members (any email; it joins them to that organization). Only organization owners and the first account can then create organizations. Set it on any server on a public domain. See [DEPLOYMENT.md](DEPLOYMENT.md#close-sign-up-on-a-public-domain). |
| `APNS_KEY_ID` / `APNS_TEAM_ID` / `APNS_KEY` | For iOS app notifications | **Not in v0.1.2.** An APNs token key from the Apple Developer account: its key ID, the team ID, and the `.p8` file's contents (or its path in `APNS_KEY_PATH`). Set all three and the iOS app can notify; leave them unset and nothing is sent to Apple. `APNS_TOPIC` is the app's bundle ID (default `com.parletto.app`); `APNS_ENVIRONMENT=sandbox` for development builds of the app. See [docs/mobile.md](docs/mobile.md#notifications). |
| `FCM_SERVICE_ACCOUNT` | For Android app notifications | **Not in v0.1.2.** The JSON key of a Firebase service account allowed to send messages (or its path in `FCM_SERVICE_ACCOUNT_PATH`). Unset, nothing is sent to Firebase. |
| `RAILS_LOG_LEVEL` | No | Defaults to `info`. |
| `WEB_CONCURRENCY` / `RAILS_MAX_THREADS` / `JOB_CONCURRENCY` | No | Puma workers, threads per worker, and Solid Queue processes. |

No Redis or external database is needed. R2 and CDN settings live in the credentials. SMTP can be set in the credentials or, on `main` (not in v0.1.2), with the `SMTP_*` variables above; a variable that is set wins over the matching credentials key. [DEPLOYMENT.md](DEPLOYMENT.md) covers TLS options, email, backups, upgrades and troubleshooting.

## Contributing

Bug reports and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request, and run `bin/ci` before pushing. Before a release tag, maintainers also run `bin/compose-smoke`, which checks the Docker Compose first run end to end (see [Releasing](CONTRIBUTING.md#releasing)). Everyone taking part is expected to follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## Security

Do not report vulnerabilities in public issues. Email them privately as described in [SECURITY.md](SECURITY.md).

## License

Parletto is released under the [MIT License](LICENSE). Third-party icons and components copied into the repository keep their own notices in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
