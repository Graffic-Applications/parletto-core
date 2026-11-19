<p align="center">
  <img src="public/logo.png" alt="Parletto" width="96" height="96">
</p>

# Parletto

Parletto is an open-source team chat app you can run yourself. It has organizations, public channels, direct messages, threaded replies, @mentions, emoji reactions and real-time delivery over WebSockets. A green dot shows which members are online, and anyone can hide their own from Settings → Notifications. It is a Ruby on Rails 8.1 app with a React front end and SQLite for storage, so one Docker container on one server is enough to run it. [docs/sizing.md](docs/sizing.md) has measured numbers for how many people, messages and connections that holds. Uploaded files are stored on local disk by default, with Cloudflare R2 as an option. A hosted version is available at [app.parletto.com](https://app.parletto.com) if you would rather not run it yourself.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/desktop-dark.png">
  <img src="docs/images/desktop-light.png" alt="Parletto on a desktop browser: the sidebar lists channels and direct messages, the Tech Talk channel shows three messages with emoji reactions, and the thread panel on the right shows the replies to the first message">
</picture>

The desktop app with a thread open, from the sample data `bin/setup` seeds.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/phone-dark.png">
  <img src="docs/images/phone-light.png" alt="Parletto on a phone: the Tech Talk channel with its messages, emoji reactions, a thread's reply count and the composer at the bottom" width="300">
</picture>

The same channel on a phone.

## Project status

Parletto is in early access and has not reached 1.0. The newest release is v0.1.2, and one maintainer runs the project. `main` is deployed continuously and is the supported line: security fixes land there, as [SECURITY.md](SECURITY.md) describes. Releases are tagged from `main` from time to time, and until 1.0 a release can change things without a deprecation period, so read the [CHANGELOG](CHANGELOG.md) before you upgrade. Everything described here is on main; see [CHANGELOG.md](CHANGELOG.md) for what is in the newest release (v0.1.2). Parletto is self-hostable and released under the [MIT License](LICENSE).

## Parletto and Parletto Pro

This repository, parletto-core, is the open-source app. Parletto Pro is the hosted service at [app.parletto.com](https://app.parletto.com). It runs a private fork of parletto-core that takes every change from this repository by merge and adds what only the hosted service needs, such as its deployment setup. Features, fixes and the API are built here first, so what you self-host from `main` is the same chat app the hosted service runs. An organization on the hosted service can be exported and imported into your own server (see [Import a Parletto export](docs/self-hosting.md#import-a-parletto-export)).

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

There are two ways to get the image: build it from source in a clone of this repository, as below, or [pull the prebuilt one](#use-the-prebuilt-image). Building from source is the one to use for now. It needs no registry access, works on any architecture and runs `main`, which is what this README describes. The prebuilt image is behind: it is v0.1.1 for now.

**While the repository is private** (it becomes public with the first open release), `git clone` asks for GitHub access to it, the prebuilt image can't be pulled (`unauthorized` or `denied`) and the `raw.githubusercontent.com` downloads below return 404. All three work without an account once the repository is public.

#### Build the image from source

Create `.env` in a clone of this repository and build the image there. The clone's `.env.example` is the one from `main`, with the newer settings:

```bash
git clone https://github.com/grafficmedia/parletto-core.git
cd parletto-core
cp .env.example .env
echo "SECRET_KEY_BASE=$(openssl rand -hex 64)" >> .env
PARLETTO_REVISION=$(git rev-parse --short HEAD) docker compose up -d --build
```

`PARLETTO_REVISION` records the commit in the image, so Settings and `parletto:doctor` show it next to the version (for example `0.1.2+unreleased (9f9baa1)`), which is what a bug report needs on `main`. Without it the build still works and shows the version alone. The first build downloads the Ruby base image, Debian packages, gems and npm packages, then compiles the front end. Expect a few minutes: about two and a half on a recent laptop with the base image already downloaded. Later builds reuse most of that work. The app is ready a few seconds after the build, when `docker compose ps` shows the container as `healthy`. Then [open it and set it up](#open-it-and-set-it-up).

The image you build is tagged with the `image:` name from `docker-compose.yml` (`ghcr.io/grafficmedia/parletto-core:latest`), so `docker compose pull` would replace it with the published release. Every source build on the host writes that same tag, whichever clone or `-p` project builds it, so the newest build takes it over from the others. For a second install on the same host, such as staging or an upgrade rehearsal, set `PARLETTO_IMAGE=parletto-core:<name>` in that install's `.env` (for example `parletto-core:staging`) so its builds get their own tag. **Not in v0.1.2:** the v0.1.2 `docker-compose.yml` ignores `PARLETTO_IMAGE`. To upgrade a source build, use `git pull` and `docker compose up -d --build` instead. The build hides npm's warnings. If you still see `npm WARN EBADENGINE` lines, they come from Debian's Node 20 in the build stage and are harmless.

#### Use the prebuilt image

A prebuilt `linux/amd64` image is published to `ghcr.io/grafficmedia/parletto-core`, so you only need the compose file and the example settings. Its `latest` tag is still v0.1.1, because the v0.1.2 image has not been published yet, so there is no `v0.1.2` tag to pull. v0.1.1 has none of the features marked **Not in v0.1.2** below. Fetch the compose file and the example settings from the release tag:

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

Without it, Compose finds no arm64 image to pull, falls back to building one, and stops with `failed to read dockerfile: open Dockerfile: no such file or directory`. With it, Compose pulls the amd64 image and Docker runs it under emulation. This works, but the app is slower than a native image, and the first boot can take a few minutes. For a native arm64 image, build from source as shown above and leave this line out of `.env`.

This runs the `latest` image, which is the newest published release (v0.1.1 for now). To stay on a specific release, set `image:` in `docker-compose.yml` to a version tag such as `ghcr.io/grafficmedia/parletto-core:v0.1.1`.

> **Release or `main`?** This README is from `main`, which has features that v0.1.2 does not have yet: `PARLETTO_SIGNUP`, the `SMTP_*` variables, `bin/rails parletto:reset_password` and the "Copy link" button for pending invitations. Sections that describe them are marked **Not in v0.1.2**. The v0.1.2 image ignores those variables without any warning and does not have the command. To use them before the next release, build from source on `main` as shown above. To read the docs for exactly the version you run, open the README at that tag, for example [v0.1.1](https://github.com/grafficmedia/parletto-core/blob/v0.1.1/README.md) for the current `latest` image.

If `docker compose up -d` stops with `unauthorized` or `denied` while pulling the image (as it does while the repository is private), or with `failed to read dockerfile`, build from source instead.

#### Open it and set it up

These steps are the same for the prebuilt image and a source build. Without `.env`, Compose stops with `env file .env not found`. To use a different port, set `PARLETTO_PORT`, either for one command (`PARLETTO_PORT=8080 docker compose up -d --build`) or as a line in `.env` so it sticks. Port 3000 is also what `bin/dev` uses, so pick another port if you run both.

Open http://localhost:3000 (or the `PARLETTO_PORT` you chose). A fresh database has no accounts, so every page leads to "Set up Parletto" (see [Your first 10 minutes](#your-first-10-minutes)). The SQLite databases and uploaded files live in the `parletto_storage` volume, so they survive `docker compose down` and image rebuilds. Compose prefixes the volume with the project name, which defaults to the directory name, so the Docker volume is `parletto-core_parletto_storage` in a clone and `parletto_parletto_storage` in the `parletto/` directory of the prebuilt-image steps. Run `docker volume ls` to find it. `.env.example` sets `DISABLE_SSL=true` so the app works over plain HTTP on localhost. On a real server, delete that line and serve HTTPS (see [TLS](DEPLOYMENT.md#tls)). Without R2 credentials, uploaded avatars, organization icons and attachments are stored in the same volume and served by the app (see below). After the first boot, [check your install](#check-your-install).

**Not in v0.1.2.** The rest of this paragraph describes `main`. On v0.1.2, email works only through an `smtp` section in encrypted credentials (see [step 2](#2-create-production-credentials)). The `SMTP_*` variables are ignored, and without credentials sending an invitation fails with "An unexpected error occurred". The invitation is saved anyway: when the person signs up with that email, it is listed under "Organizations You're Invited To" with an "Accept Invitation" button. There is no "Copy link" button and no command to reset a password.

Owners can also share one invite link for everyone instead of inviting each email: Organization Settings → Members → "Invite links" creates a link that expires after 1 day, 7 days, 30 days or never, with an optional maximum number of uses. Copy it when it is created: only a digest of it is stored, so it is shown once. The list shows each link's uses and revokes it. Anyone opening the link while signed in joins the organization with one click (a member just lands in it). Signed out, they sign up through the link, or log in and come back to it, and join. With `PARLETTO_SIGNUP=invite_only` a valid invite link counts as an invitation for sign-up, whatever the email. A revoked, expired or used-up link says "This invite link is no longer valid".

Email is optional. Without it, Parletto does not send invitation or password-reset emails: the members page tells you to share the sign-up link with people you invite ("Copy link" on each pending invitation copies it again later), and the forgot-password screen says email is not configured and to ask the person who runs the server. That person can [reset the password](#reset-a-users-password) from the command line. To send email, uncomment the `SMTP_*` lines in `.env` and run `docker compose up -d` (`docker compose restart` does not reload `.env`; see [Email (SMTP)](DEPLOYMENT.md#email-smtp)).

`public/robots.txt` asks search engines not to crawl the instance, so its login and signup pages stay out of search results. To allow crawling, change the file in a fork or mount your own over `/rails/public/robots.txt`.

#### Your first 10 minutes

**Not in v0.1.2**, where you sign up and then create the organization on the next page.

1. **Create the admin and the workspace.** On a fresh install every page leads to "Set up Parletto". Enter a workspace name and your account. You become the owner of that workspace and the server's first account (with `PARLETTO_SIGNUP=invite_only`, the one that can always create organizations), and you land in the workspace. Once an account exists the page is the normal sign-up, so do this before you share the address.
2. **Create channels and pick the defaults, before you invite anyone.** Every workspace starts with a General channel, which everyone who joins is added to. "Create a channel" in the workspace's "Get started" card adds more: type the name, click "Create", then add people or click "Skip". Organization Settings → Default channels picks the channels people are added to when they join, besides General. Someone who joined before you picked a channel is not added to it, but can join any public channel themselves.
3. **Invite people.** Organization Settings → Members (the gear at the bottom left, or "Invite your team" in the "Get started" card). Without email, the quickest way is an invite link: under "Invite links" click "Create invite link", then "Copy invite link" (it is shown only once) and send it to your team however you like. Whoever opens it clicks "Sign up to join", creates an account and lands in the workspace, and what they post in General shows up in your window as they send it. You can also invite by email: without SMTP nothing is sent, so copy each invitation's link and send it yourself. The card ticks "Invite your team" once someone has joined, and shows how many invitations are still pending until then.
4. **Set up mail**, so invitations and password resets reach people (until you do, the "Get started" card lists this step): set `SMTP_ADDRESS`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `SMTP_FROM` and `ACTION_MAILER_HOST` in `.env` (see [Environment variables](#environment-variables)), then `docker compose up -d`. Any SMTP service works. For Resend, that is `SMTP_ADDRESS=smtp.resend.com`, `SMTP_USERNAME=resend` and an API key as `SMTP_PASSWORD`, sending from a domain verified in Resend.
5. **Set up backups.** Everything lives in the storage volume: copy it on a schedule as in [Back up and restore](#back-up-and-restore), and try a restore once.

Then [check your install](#check-your-install).

### Check your install

**Not in v0.1.2.** `docker compose exec web bin/rails parletto:doctor` (`docker exec parletto ...` with `docker run`) checks the credentials, the host in invitation and reset links (`ACTION_MAILER_HOST`), email, whether HTTPS and Web Push are set up, the storage volume and free space, the R2 bucket if you use one, pending migrations, the SQLite databases and the background jobs. It prints OK, WARN or FAIL with a fix for each, changes nothing and sends no email. It exits non-zero when something FAILs, so a script or monitor can run it. On a fresh quick start, Mail, Host and HTTPS are warnings: without SMTP no email is sent, the links Parletto shows in the app use the address you opened it at, and `DISABLE_SSL=true` is fine on http://localhost. The HTTPS warning says secure cookies and HSTS are off, and that browsers allow notifications when Parletto is closed only on https:// or http://localhost, so on http://localhost they work. Set `ACTION_MAILER_HOST` to that address when you set up email, or Host becomes a FAIL. A `localhost` address is a FAIL too, because links in mail would only work on the server itself, except with `DISABLE_SSL=true`: a local trial that captures mail, for example with Mailpit, gets a Host warning instead. In production with HTTPS on, a second Push line opens a connection (no request) to port 443 of the Google, Mozilla and Apple push services and WARNs, never FAILs, naming any it can't reach; set `PARLETTO_DOCTOR_OFFLINE=1` to skip it on an offline or air-gapped server.

### Something not working?

1. **Run the doctor** as in [Check your install](#check-your-install): `docker compose exec web bin/rails parletto:doctor` (`docker exec parletto bin/rails parletto:doctor` with `docker run`). Its first lines name the version and commit, Ruby, Rails, Node, the database, the architecture and how Parletto is installed, and each check below them says how to fix what it finds. It replaces email addresses with `c***@example.com` and prints no secrets, so you can paste its output as it is. `REDACT=0` before the command shows the full addresses.
2. **Read the log.** `docker compose logs --tail 200 web` (`docker logs --tail 200 parletto` with `docker run`) shows the latest requests and errors. Add `-f` and reproduce the problem to watch it happen. With `bin/dev`, the log is in the terminal and in `log/development.log`.
3. **Open an issue** with the [bug report template](https://github.com/grafficmedia/parletto-core/issues/new?template=bug_report.md), which Settings also links to as "Report a problem" under the version. Paste the doctor output, say how you installed Parletto and which browser or app you use, and give the steps, what you expected and what happened, with a screenshot. That is usually enough for a fix without a follow-up question.

For a security vulnerability, don't open an issue: report it privately as [SECURITY.md](SECURITY.md) describes.

### Upgrade

Images are published only for releases. Each one is tagged with its version (for example `v1.2.0`) and `sha-<commit>`, and `latest` points at the newest release, so you can pin `image:` in `docker-compose.yml` to a version.

**Versioning:** `vX.Y.Z` tags are stable releases and `latest` is the newest of them. Read [CHANGELOG.md](CHANGELOG.md) or the [releases page](https://github.com/grafficmedia/parletto-core/releases) for what changed before you pull.

Run these from the directory that holds `docker-compose.yml`.

1. **Back up.** Run `bin/backup` (see [Back up and restore](#back-up-and-restore)). It copies every database and the uploads stored on local disk into `backups/<YYYYMMDD-HHMMSS>/` while the app keeps running. Uploads stored in R2 are not in the volume. Back those up separately.

   The upgrade also needs free space for the backup and the new image (about 1 GB). Check with `df -h` on a server. With Docker Desktop, the images and volumes share one virtual disk, so run `docker run --rm alpine df -h /` and `docker system df`. When that disk is full, the new version cannot start (see step 4).

   If you build from source, do step 2's `git fetch --tags` and `git checkout` first and then run `bin/backup`. Checking out the new code doesn't touch the running app, which keeps its image until you build and start the new one. On v0.1.2 and earlier this is the only way to run `bin/backup` in a clone: those releases don't have it. Don't download it into `bin/` as shown for compose-only installs, because `git checkout` then stops with `The following untracked working tree files would be overwritten by checkout: bin/backup bin/restore`. If that happened, delete the two files and run the checkout again; the new version brings them.

2. **Get the new version.** With the prebuilt image, run `docker compose pull`. If you pinned `image:` (or `PARLETTO_IMAGE` in `.env`) to a version, change the tag first. If you build from source, check out the new version and build it:

   ```bash
   git fetch --tags
   git checkout vX.Y.Z    # a release, or: git switch main && git pull
   PARLETTO_REVISION=$(git rev-parse --short HEAD) docker compose build
   ```

   A plain `git pull` stops with `You are not currently on a branch` once you have checked out a tag, which is also where rolling back leaves you. If `git checkout` stops with `Your local changes to the following files would be overwritten by checkout: docker-compose.yml`, you edited the compose file (for example its ports or the credentials mount), and the new version changes it too. Move your changes into a `docker-compose.override.yml` next to it, as [DEPLOYMENT.md](DEPLOYMENT.md#docker-compose) shows, then run `git checkout -- docker-compose.yml` and the checkout again. `git diff docker-compose.yml` shows what you changed. `backups/` is in `.dockerignore`, so the backups are not copied into the image. Releases up to v0.1.2 do not ignore it yet, so an image built from one of those tags (for example when you roll back) contains `backups/`. Don't push that image anywhere.

   If the build stops at `npm ci` with a network error such as `ERR_SOCKET_TIMEOUT`, run `docker compose build` again. The running app is untouched until step 3.

   `docker compose build` replaces the image tag this install uses (`PARLETTO_IMAGE` if `.env` sets it, otherwise `ghcr.io/grafficmedia/parletto-core:latest`). To rehearse an upgrade next to a running install, do it in a second clone with its own `PARLETTO_IMAGE` and `-p` project name, so neither the running install's image nor its volume is touched.

3. **Start it.** Run `docker compose up -d`. When the new container starts, `bin/rails db:prepare` applies any pending migrations before the server boots.

4. **Check the logs.** Run `docker compose logs web`. Each migration prints `Migrating to <Name> (<version>)` and then `== <version> <Name>: migrated`, and `Server started` follows once they are done. `docker compose ps` should show the container as `healthy` within a minute. Restarting later does not run them again. If a migration fails, the error is in the same log and the container keeps restarting without serving requests. Roll back as below and open an issue with the log. If every restart stops at `SQLite3::IOException: disk I/O error` during `db:prepare`, the disk is full and nothing was migrated: free space (step 1) and run `docker compose up -d` again.

   Upgrading from v0.1.2 or earlier runs a one-time backfill that links files already posted in messages to those messages, so the channel checks on files apply to them. It prints a count such as `Relinked 6 attachments in 3 rich texts (0 attachments matched no file)`. "Matched no file" counts attachments whose file could not be found in the message's organization (for example, it was deleted). They are left unchanged. Afterwards, files in private channels and DMs open only for that channel's members. The same upgrade also prints `Renamed N duplicate channel names` (channel names become unique per organization, ignoring case, so the oldest channel keeps its name and a later "Design" or "design" becomes, for example, "design (2)"; a `Renaming channel 3 in organization 1: "design" -> "design (2)"` line names each one, and nothing is deleted) and `Backfilled plain text for N messages` (for message search). The [CHANGELOG](CHANGELOG.md) has the details.

5. **Check the install.** Run `docker compose exec web bin/rails parletto:doctor` (see [Check your install](#check-your-install)). Migrations should be `OK` and nothing should FAIL.

**Roll back** by restoring the backup and starting the old version. Anything written after the backup, such as new messages, is lost. Files uploaded since then stay in the volume, but nothing links to them. Sessions are in the database too, so anyone who signed in after the backup has to sign in again. Rolling back to v0.1.2 or earlier also undoes the file checks from step 4: files in private channels and DMs open for every member of the organization again until you upgrade. Replace `20250101-120000` with your backup. Run `bin/restore` before you check out the old version, because v0.1.2 and earlier don't have it. `--no-start` leaves the app stopped, so the new version never opens the restored databases:

```bash
bin/restore --no-start backups/20250101-120000
```

Then set `image:` (or `PARLETTO_IMAGE` in `.env`) back to the previous version tag (or `git checkout` the previous tag and run `docker compose build`) and run `docker compose up -d`. Start it only once the old image is in place: if `docker compose build` fails, the image tag still holds the new version, and `docker compose up -d` would start it and migrate the restored databases again. Run the build again until it succeeds. Checking out v0.1.2 or earlier also removes `bin/backup` and `bin/restore` from the clone until you upgrade again. A source build is now on a tag, so upgrade it again with `git checkout` as in step 2, not `git pull`. The rebuilt old version takes over the image tag, so anything else on the host that runs the same tag without `--build` gets it too. `docker compose pull` would replace it with the published release. Releases up to v0.1.2 ignore `PARLETTO_IMAGE` and always tag their build `ghcr.io/grafficmedia/parletto-core:latest`, so when you roll a second install back to one of them, set its tag in a `docker-compose.override.yml` next to `docker-compose.yml` before you build:

```yaml
services:
  web:
    image: parletto-core:staging   # the PARLETTO_IMAGE value from .env
```

Don't change `image:` in `docker-compose.yml` itself: the next upgrade's `git checkout` would then stop with `Your local changes to the following files would be overwritten by checkout: docker-compose.yml`. The override can stay after you upgrade again, because on `main` it names the same tag as `PARLETTO_IMAGE`.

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

### Manual setup with `docker run`

These steps build and run the image by hand and add encrypted credentials for SMTP and Cloudflare R2. Use them on a production server, or carry the same settings over to `docker-compose.yml`.

### 1. Build the image

```bash
git clone https://github.com/grafficmedia/parletto-core.git
cd parletto-core
docker build --build-arg PARLETTO_REVISION=$(git rev-parse --short HEAD) -t parletto .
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
| `SOLID_QUEUE_IN_PUMA` | Yes, or run `bin/jobs` | Set to `true` to run the job runner inside the web process, as `docker-compose.yml` already does. Otherwise run `bin/jobs` in a second container with the same volume. Without a job runner, polls never close or post results, link previews never appear, password-reset emails are not sent, reminders and "Send later" messages never arrive, away emails are never sent, and abandoned uploads are never deleted. See [DEPLOYMENT.md](DEPLOYMENT.md#background-jobs-required). |
| `ACTION_MAILER_HOST` | For email | Host used in links in invitation, password-reset and away emails. Defaults to `example.com`. |
| `SMTP_ADDRESS` | For email | **Not in v0.1.2** (on v0.1.2, use the `smtp` credentials). SMTP server, for example `smtp.example.com`. Without it (or an `smtp` section in the credentials), no email is sent. |
| `SMTP_PORT` | No | **Not in v0.1.2.** Defaults to `587`. STARTTLS is used when the server offers it. |
| `SMTP_USERNAME` / `SMTP_PASSWORD` | For email | **Not in v0.1.2.** SMTP login. Leave unset for a relay that needs none. |
| `SMTP_AUTHENTICATION` | No | **Not in v0.1.2.** `plain` (default when a user name is set), `login` or `cram_md5`. |
| `SMTP_FROM` | For email | **Not in v0.1.2.** Sender address for all emails. Defaults to `noreply@example.com`. |
| `PARLETTO_SIGNUP` | No | **Not in v0.1.2**, which ignores it and leaves sign-up open. `open` (default) lets anyone sign up and create organizations. `invite_only` allows the first account, then only people with a pending invitation for their email (from the link in the invitation) or a valid invite link from Organization Settings → Members (any email; it joins them to that organization). Only organization owners and the first account can then create organizations. Set it on any server on a public domain. See [DEPLOYMENT.md](DEPLOYMENT.md#close-sign-up-on-a-public-domain). |
| `PARLETTO_AWAY_MINUTES` | No | **Not in v0.1.2.** Minutes without an open Parletto tab or request before a member counts as away and can get an email about unread DMs and mentions. Defaults to `30`. See [docs/self-hosting.md](docs/self-hosting.md#away-emails-about-unread-dms-and-mentions). |
| `PARLETTO_DIGEST_HOURS` | No | **Not in v0.1.2.** At most one of those emails per member and organization in this many hours. Defaults to `24`. |
| `APNS_KEY_ID` / `APNS_TEAM_ID` / `APNS_KEY` | For iOS app notifications | **Not in v0.1.2.** An APNs token key from the Apple Developer account: its key ID, the team ID, and the `.p8` file's contents (or its path in `APNS_KEY_PATH`). Set all three and the iOS app can notify; leave them unset and nothing is sent to Apple. `APNS_TOPIC` is the app's bundle ID (default `com.parletto.app`); `APNS_ENVIRONMENT=sandbox` for development builds of the app. See [docs/mobile.md](docs/mobile.md#notifications). |
| `FCM_SERVICE_ACCOUNT` | For Android app notifications | **Not in v0.1.2.** The JSON key of a Firebase service account allowed to send messages (or its path in `FCM_SERVICE_ACCOUNT_PATH`). Unset, nothing is sent to Firebase. |
| `RAILS_LOG_LEVEL` | No | Defaults to `info`. |
| `WEB_CONCURRENCY` / `RAILS_MAX_THREADS` / `JOB_CONCURRENCY` | No | Puma workers, threads per worker, and Solid Queue processes. |

No Redis or external database is needed. R2 and CDN settings live in the credentials. SMTP can be set in the credentials or, on `main` (not in v0.1.2), with the `SMTP_*` variables above; a variable that is set wins over the matching credentials key. [DEPLOYMENT.md](DEPLOYMENT.md) covers TLS options, email, backups, upgrades and troubleshooting.

## More documentation

- [Import from Slack](docs/slack-import.md): import a workspace export's public channels, members, messages, threads and reactions into an existing organization with `bin/rails "parletto:import:slack[ORG_SLUG,/path/to/export]"`.
- [Import a Parletto export](docs/self-hosting.md#import-a-parletto-export): move an organization between servers, for example from app.parletto.com to your own.
- [Notifications when Parletto is closed](docs/self-hosting.md#notifications-when-parletto-is-closed): Settings → Notifications subscribes a browser to Web Push, which needs HTTPS and outbound access to the browser vendor's push service.
- [Incoming webhooks](docs/integrations.md#incoming-webhooks): scripts, CI and monitoring can post into a channel, and Slack-format payloads work too.
- [Outgoing webhooks](docs/integrations.md#outgoing-webhooks): have new messages pushed to your server instead of polling.
- [Bots and the API](docs/integrations.md#bots-and-the-api): bots read messages, reply in threads, react and edit and delete their own messages through `/api/v1`. [docs/bots-api.md](docs/bots-api.md) lists every endpoint, with curl examples.
- [Two-factor sign-in](docs/security.md#two-factor-sign-in): people turn it on with an authenticator app, an owner can make it mandatory for an organization, and whoever runs the server can turn it off for someone who lost both their app and all their recovery codes.
- [Audit log](docs/security.md#audit-log): owners can filter the audit log and download it as CSV.
- [Deleting an account](docs/security.md#deleting-an-account): people delete their own account from Settings → About Me; it is anonymized rather than removed, so conversations stay readable.
- [Mobile apps](docs/mobile.md), [Cloudflare R2 setup](docs/r2-setup.md) and [DEPLOYMENT.md](DEPLOYMENT.md) for production.

## Contributing

Bug reports and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request, and run `bin/ci` before pushing. Before a release tag, maintainers also run `bin/compose-smoke`, which checks the Docker Compose first run end to end (see [Releasing](CONTRIBUTING.md#releasing)). Everyone taking part is expected to follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## Security

Do not report vulnerabilities in public issues. Email them privately as described in [SECURITY.md](SECURITY.md).

## License

Parletto is released under the [MIT License](LICENSE). Third-party icons and components copied into the repository keep their own notices in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
