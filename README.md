<p align="center">
  <img src="public/logo.png" alt="Parletto" width="96" height="96">
</p>

# Parletto

Parletto is an open-source team chat app you can run yourself. It has organizations, public channels, direct messages, threaded replies, @mentions, emoji reactions and real-time delivery over WebSockets. A green dot shows which members are online, and anyone can hide their own from Settings → Notifications. It is a Ruby on Rails 8.1 app with a React front end and SQLite for storage, so one Docker container on one server is enough to run it. PostgreSQL works too ([Use PostgreSQL](#use-postgresql)). [docs/sizing.md](docs/sizing.md) has measured numbers for how many people, messages and connections that holds. Uploaded files are stored on local disk by default, with Cloudflare R2 as an option. The project website is [parletto.com](https://parletto.com), and it has the [self-hosting guide](https://parletto.com/docs/self-hosting/) too.

A hosted version also exists, at [parletto.com](https://parletto.com), if you would rather not run it yourself.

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

Parletto is in early access and has not reached 1.0. The newest release is v0.1.51, and one maintainer runs the project. `main` is deployed continuously and is the supported line: security fixes land there, as [SECURITY.md](SECURITY.md) describes. Releases are tagged from `main` from time to time, and until 1.0 a release can change things without a deprecation period, so read the [CHANGELOG](CHANGELOG.md) before you upgrade. Everything described here is on main; see [CHANGELOG.md](CHANGELOG.md) for what is in the newest release (v0.1.51). Parletto is self-hostable and released under the [MIT License](LICENSE).

## Parletto and Parletto Pro

This repository, parletto-core, is the open-source app. Parletto Pro is the hosted service at [app.parletto.com](https://app.parletto.com). It runs a private fork of parletto-core that takes every change from this repository by merge and adds what only the hosted service needs, such as its deployment setup. Features, fixes and the API are built here first, so what you self-host from `main` is the same chat app the hosted service runs. An organization on the hosted service can be exported and imported into your own server (see [Import a Parletto export](docs/self-hosting.md#import-a-parletto-export)).

## How it is built

| Part | What it uses |
| --- | --- |
| Back end | Ruby 3.4.13, Rails 8.1 |
| Front end | React 19 + TypeScript single-page app, bundled by Vite ([vite_rails](https://vite-ruby.netlify.app/)), styled with Tailwind CSS |
| Server-rendered views | ERB is used only for the page shell that boots React (`app/views/layouts/react.html.erb`) and for emails |
| Rich text | Trix and Action Text |
| Database | SQLite, used for app data, cache (Solid Cache), jobs (Solid Queue) and WebSockets (Solid Cable). App data can live in PostgreSQL 16 instead (see [Use PostgreSQL](#use-postgresql)) |
| Real time | Action Cable (async adapter in development, Solid Cable in production; no Redis needed) |
| File storage | Local disk by default; Cloudflare R2 and an asset CDN optionally (see [Cloudflare R2 is optional](#cloudflare-r2-is-optional)) |

The app started out with Hotwire/Stimulus views. Those Stimulus controllers have since been replaced by React. New UI goes in `app/javascript/react/`. The JSON API it talks to is under `app/controllers/api/v1/`.

## Run it locally

### Prerequisites

- **Ruby 3.4.13** (the version in `.ruby-version`, used by CI and the Docker image, and the recommended local version). Install it with a version manager such as [rbenv](https://github.com/rbenv/rbenv), [mise](https://mise.jdx.dev/) or [asdf](https://asdf-vm.com/). With rbenv, run `rbenv install 3.4.13`, which compiles Ruby from source (see the Debian/Ubuntu packages below). With mise, run `mise settings add idiomatic_version_file_enable_tools ruby` once, then `mise install` in the clone. mise does not read `.ruby-version` until you turn that setting on, and `mise use ruby@3.4.13` writes an untracked `mise.toml` into the clone. A newer Ruby, such as Homebrew's current `ruby` (4.0.x), also works for local development: `bundle install` succeeds with the committed `Gemfile.lock`, and `bin/rails test` passes on Ruby 4.0.7.
  - The `sqlite3` and `nokogiri` gems install precompiled when your platform is listed under `PLATFORMS` in `Gemfile.lock`. If `bundle install` asks you to add your platform, or asks for pkg-config because it is compiling a gem from source, run `bundle lock --add-platform <platform>` (`ruby -e 'puts Gem::Platform.local'` prints it) and include the lockfile change in your pull request.
- **Node.js 20.19+ or 22.12+** with npm (Vite 8 requires `^20.19.0 || >=22.12.0`; CI uses Node 20 and the Docker image installs Debian's Node 20.19). Below Node 22.18, `npm ci` prints `EBADENGINE` warnings for the `@babel/*` 8 packages, which only Jest uses. They are harmless, and `npm test` passes on Node 20. Use Node 22.18+ or 24.11+ for a clean install. Debian 12 and Ubuntu 24.04 package Node 18, which is too old, so install Node with a version manager (for example `mise use --global node@22`) or from [NodeSource](https://github.com/nodesource/distributions) on those releases. Debian 13's packaged Node 20.19 works.
- **SQLite 3** (preinstalled on macOS and most Linux distributions)
- **libvips**, which Active Storage uses to read image uploads (avatars, organization icons, attachments) and which some tests need: `brew install vips` on macOS
- **Git**

On Debian/Ubuntu you also need build tools for native gems, libvips and time zone data: `sudo apt-get install build-essential libyaml-dev libsqlite3-dev pkg-config libvips tzdata`. To compile Ruby with rbenv or asdf, also install `libssl-dev zlib1g-dev libffi-dev`. Without them, `rbenv install 3.4.13` stops with `zlib.h: No such file or directory`.

### Set up and start

```bash
git clone https://github.com/Graffic-Applications/parletto-core.git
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

The `Dockerfile` builds a production image. The image runs Rails behind [Thruster](https://github.com/basecamp/thruster), which serves HTTP on port 80. If you give it a domain, it also serves HTTPS on port 443 with an automatic Let's Encrypt certificate. When the container starts, `bin/docker-entrypoint` runs `bin/rails db:prepare`, which creates or migrates the SQLite databases. You don't need Ruby or Node on the server, only Docker. To upgrade an install, see [UPGRADING.md](UPGRADING.md). The same guides are on the website: [Self-hosting](https://parletto.com/docs/self-hosting/) and [Upgrading](https://parletto.com/docs/self-hosting/upgrading/). For what a healthy install looks like after a week (memory, logs, disk, background jobs) and what to do when it isn't, see [docs/operations.md](docs/operations.md).

### Prepare a server

On a fresh Linux server, such as an Ubuntu 24.04 VPS, install Docker Engine with the Compose plugin first. Docker's convenience script installs both:

```bash
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER   # lets you run docker without sudo; log out and back in for it to apply
```

[Docker's install guide](https://docs.docker.com/engine/install/ubuntu/) has the same steps with apt. Ubuntu's own `docker.io` package doesn't include `docker compose`, so if you use it, install `docker-compose-v2` too. `docker compose version` checks that Compose is there. Until you have logged in again after `usermod`, every `docker` command, `bin/backup` and `bin/restore` stops with `permission denied while trying to connect to the docker API`. The steps below also use `git`, `curl` and `openssl`, which Ubuntu's server images include.

The quick start publishes the app on port 3000 of every address the server has, over plain HTTP. Docker adds its own firewall rules for published ports, and they take precedence over `ufw`, so `ufw deny 3000` doesn't close the port. A cloud provider's firewall does close it. For a trial on a server, publish the port on the server itself only, by adding `PARLETTO_PORT=127.0.0.1:3000` to `.env` before `docker compose up`. Then open it from your own computer through an SSH tunnel:

```bash
ssh -L 3000:localhost:3000 you@your-server   # keep it open, then browse to http://localhost:3000
```

Over the tunnel the browser treats the address as localhost, so the "Copy link" buttons and browser notifications work as they do on a laptop. You can also open http://your-server-ip:3000 directly. The app works there, but it is open to anyone who finds it, and on a fresh install whoever opens it first can create the admin account. The "Copy" buttons also say "Copying is not available here" (the link is shown for you to copy by hand), and notifications say "Needs HTTPS". For a server people use, open ports 22, 80 and 443, point a domain at it and serve HTTPS as in [DEPLOYMENT.md](DEPLOYMENT.md#docker-compose).

### Quick start with Docker Compose

There are two ways to get the image: [pull the prebuilt one](#use-the-prebuilt-image), a release, or [build it from source](#build-the-image-from-source) in a clone of this repository. The prebuilt image is the quickest: no clone and no build, and anyone can pull it without logging in. Build from source to run `main`, which has changes newer than the last release, or for a native image on an arm64 host before v0.1.10, the first release with a prebuilt `linux/arm64` image.

#### Use the prebuilt image

A prebuilt image of every release since v0.1.3 is published to `ghcr.io/graffic-applications/parletto-core`, so you only need the compose file and the example settings. Its `latest` tag is the newest release, v0.1.51. Fetch the compose file and the example settings from the release tag:

```bash
mkdir parletto && cd parletto
curl -fsSL -O https://raw.githubusercontent.com/Graffic-Applications/parletto-core/v0.1.51/docker-compose.yml
curl -fsSL -o .env https://raw.githubusercontent.com/Graffic-Applications/parletto-core/v0.1.51/.env.example
echo "SECRET_KEY_BASE=$(openssl rand -hex 64)" >> .env
docker compose up -d
```

From v0.1.10 on, each release is published for both `linux/amd64` and `linux/arm64`, and Docker pulls the one that matches the host. v0.1.9 and older are `linux/amd64` only, so on an arm64 host (an Apple Silicon Mac or an ARM server) running one of them, also run this before `docker compose up -d`:

```bash
echo "DOCKER_DEFAULT_PLATFORM=linux/amd64" >> .env
```

Without it, Compose finds no arm64 image to pull, falls back to building one, and stops with `failed to read dockerfile: open Dockerfile: no such file or directory`. With it, Docker runs the amd64 image under emulation: slower than native, and the first boot can take a few minutes. Remove the line once you move to v0.1.10 or later, or [build from source](#build-the-image-from-source) for a native image now.

This runs the `latest` image, which is the newest published release (v0.1.51), and a later `docker compose pull` moves it to the next release. To stay on a release until you choose to upgrade, pin its tag in `.env` before `docker compose up -d` (see [Pin a version](UPGRADING.md#pin-a-version)):

```bash
echo "PARLETTO_IMAGE=ghcr.io/graffic-applications/parletto-core:v0.1.51" >> .env
```

> **Release or `main`?** This README is from `main`. Sections marked **Since v0.1.3** describe features that v0.1.2 and earlier don't have, such as `PARLETTO_SIGNUP`, the `SMTP_*` variables, `bin/rails parletto:reset_password` and the "Copy link" button for pending invitations. Older images ignore those variables without any warning and don't have the command. To read the docs for exactly the version you run, open the README at that tag, for example [v0.1.51](https://github.com/Graffic-Applications/parletto-core/blob/v0.1.51/README.md) for the current `latest` image.

The image is public, so pulling it needs no login. If `docker compose up -d` still stops with `unauthorized` or `denied` while pulling it, Docker is sending old `ghcr.io` credentials that GitHub rejects: run `docker logout ghcr.io` and try again. If it stops with `failed to read dockerfile` on an arm64 host, the release has no arm64 image (v0.1.9 and older): add the `DOCKER_DEFAULT_PLATFORM` line above, or build from source.

#### Build the image from source

Create `.env` in a clone of this repository and build the image there. The clone's `.env.example` is the one from `main`, with the newer settings:

```bash
git clone https://github.com/Graffic-Applications/parletto-core.git
cd parletto-core
cp .env.example .env
echo "SECRET_KEY_BASE=$(openssl rand -hex 64)" >> .env
PARLETTO_REVISION=$(git rev-parse --short HEAD) docker compose up -d --build
```

`PARLETTO_REVISION` records the commit in the image, so Settings and `parletto:doctor` show it next to the version (for example `0.1.19+unreleased (9f9baa1)` on a build of `main` after a release), which is what a bug report needs. Without it the build still works and shows the version alone. The first build downloads the Ruby base image, Debian packages, gems and npm packages, then compiles the front end. Expect a few minutes: about two and a half on a recent laptop with the base image already downloaded. Later builds reuse most of that work. If the build stops at `npm ci` with a network error such as `ERR_SOCKET_TIMEOUT`, the server's connection to the npm registry was too slow. Run the same command again: the finished steps are cached, and nothing has started yet. The app is ready a few seconds after the build, when `docker compose ps` shows the container as `healthy`. Then [open it and set it up](#open-it-and-set-it-up).

The image you build is tagged with the `image:` name from `docker-compose.yml` (`ghcr.io/graffic-applications/parletto-core:latest`), so `docker compose pull` would replace it with the published release. Every source build on the host writes that same tag, whichever clone or `-p` project builds it, so the newest build takes it over from the others. For a second install on the same host, such as staging or an upgrade rehearsal, set `PARLETTO_IMAGE=parletto-core:<name>` and `COMPOSE_PROJECT_NAME=<name>` in that install's `.env` (for example `parletto-core:staging` and `staging`) so its builds get their own tag and it gets its own containers and volume. A second clone is also called `parletto-core`, so without `COMPOSE_PROJECT_NAME` it would share the first one's `parletto-core_parletto_storage` volume. Keep the name in `.env` rather than passing `-p`, because `bin/backup` and `bin/restore` read it from there. **Since v0.1.3.** The v0.1.2 `docker-compose.yml` ignores `PARLETTO_IMAGE`. To upgrade a source build, use `git pull` and `docker compose up -d --build` instead. The build hides npm's warnings. If you still see `npm WARN EBADENGINE` lines, they come from Debian's Node 20 in the build stage and are harmless.

#### Use PostgreSQL

**Since v0.1.3.** SQLite is the default and needs nothing else. To keep the main database (people, organizations, channels, messages) in PostgreSQL 16 instead, the database Parletto Pro runs on, add two lines to `.env` before the first `docker compose up`, then start it as above:

```bash
echo "COMPOSE_FILE=docker-compose.yml:docker-compose.postgres.yml" >> .env
echo "POSTGRES_PASSWORD=$(openssl rand -hex 32)" >> .env
PARLETTO_REVISION=$(git rev-parse --short HEAD) docker compose up -d --build
```

With the prebuilt image, fetch `docker-compose.postgres.yml` from the same release tag as `docker-compose.yml`, add the same two lines and run `docker compose up -d`:

```bash
curl -fsSL -O https://raw.githubusercontent.com/Graffic-Applications/parletto-core/v0.1.51/docker-compose.postgres.yml
```

`docker-compose.postgres.yml` adds a `db` service running `postgres:16`, with its data in a second volume, `parletto_postgres` (`parletto-core_parletto_postgres` in a clone). It points the app at it with `DATABASE_URL`, and the app waits until PostgreSQL is ready. On the first start `db:prepare` creates the tables, as it does with SQLite. The cache, job queue and WebSocket databases stay in SQLite in the `parletto_storage` volume, and so do uploads on local disk, so keep both volumes. Every other step in this README works the same. `parletto:doctor` names `PostgreSQL 16.x` in its header and counts 3 SQLite databases, and `bin/backup` adds a `pg_dump` of the database as `production.pgdump` to each backup (see [Back up and restore](#back-up-and-restore)). Keep `COMPOSE_FILE` in `.env` rather than passing `-f` on the command line, because `bin/backup` and `bin/restore` read it from there. Use a hex password as above: characters such as `@`, `/` or `#` would have to be URL-encoded in `DATABASE_URL`.

This is for a new install. Adding the lines to an install that already has data starts an empty PostgreSQL database: nothing is copied from SQLite. To bring the data along, follow [Move from SQLite to PostgreSQL](#move-from-sqlite-to-postgresql) instead. To use a PostgreSQL server you already run instead of the `db` service, leave `COMPOSE_FILE` out and set `DATABASE_URL=postgres://user:password@host:5432/parletto_production` in `.env`. The database must exist, or the user needs the right to create it. Back it up with that server's own tools, because `bin/backup` only dumps the `db` service.

#### Move from SQLite to PostgreSQL

**Since v0.1.3.** An install that started on SQLite can move its main database to PostgreSQL with everything in it: people and their sign-ins (two-factor included), organizations, channels, memberships, messages, threads, reactions, saved messages, pins, uploaded files' records, invitations and push subscriptions, with the same ids and timestamps. `bin/restore` can't do this, because a SQLite backup is a database file that PostgreSQL can't read, so the move is a command, `parletto:db:move_to_postgres`. Run these from the directory that holds `docker-compose.yml`:

```bash
docker compose up -d                       # 1. on SQLite, with the version you will run on PostgreSQL
bin/backup                                 # 2. the way back, if you need one
docker compose stop web                    # 3. nothing may write while it copies
echo "COMPOSE_FILE=docker-compose.yml:docker-compose.postgres.yml" >> .env
echo "POSTGRES_PASSWORD=$(openssl rand -hex 32)" >> .env
docker compose run --rm web bin/rails db:prepare parletto:db:move_to_postgres   # 4. copy
docker compose up -d                       # 5. start on PostgreSQL
docker compose exec web bin/rails parletto:doctor
```

1. Upgrade first if you are going to ([UPGRADING.md](UPGRADING.md)) and start the app once on SQLite, so the SQLite database has every migration of that version. The move refuses to copy between databases at different migrations.
2. `bin/backup` copies the SQLite databases and the uploads, as in [Back up and restore](#back-up-and-restore).
3. The two lines in `.env` are the ones from [Use PostgreSQL](#use-postgresql). With a PostgreSQL server you already run, set `DATABASE_URL` in `.env` instead.
4. `docker compose run` starts the `db` service. `db:prepare` creates the tables in PostgreSQL, and `parletto:db:move_to_postgres` copies `storage/production.sqlite3` into them, table by table in one transaction. It prints each table's row count, sets every id sequence past the largest copied id so new rows don't collide, and counts the rows on both sides. If anything fails or a count differs, it rolls back, prints why, and PostgreSQL stays empty, so you can fix the cause and run the same command again. It only copies into an empty database: run it on one that already has rows and it stops and names them. `SQLITE_DATABASE=/rails/storage/other.sqlite3` copies a different file.
5. The app now runs on PostgreSQL, and `parletto:doctor` names it in its header. Every new `bin/backup` dumps it as `production.pgdump`. Make one now.

The move never changes the SQLite file. It stays in the `parletto_storage` volume, unused, next to the cache, job queue and WebSocket databases, which stay in SQLite, and the uploads, which don't move either. To go back, delete the two lines from `.env` and run `docker compose up -d`: the app is on SQLite again, as it was at the move, and anything written on PostgreSQL since is not there.

#### Open it and set it up

These steps are the same for the prebuilt image and a source build. Without `.env`, Compose stops with `env file .env not found`. To use a different port, set `PARLETTO_PORT`, either for one command (`PARLETTO_PORT=8080 docker compose up -d --build`) or as a line in `.env` so it sticks. Port 3000 is also what `bin/dev` uses, so pick another port if you run both. `PARLETTO_PORT` can also include an address, as in `127.0.0.1:3000` (see [Prepare a server](#prepare-a-server)).

Open http://localhost:3000 (or the `PARLETTO_PORT` you chose), on a server through the SSH tunnel from [Prepare a server](#prepare-a-server). A fresh database has no accounts, so every page leads to "Set up Parletto" (see [Your first 10 minutes](#your-first-10-minutes)). The SQLite databases and uploaded files live in the `parletto_storage` volume, so they survive `docker compose down` and image rebuilds. Compose prefixes the volume with the project name, which defaults to the directory name, so the Docker volume is `parletto-core_parletto_storage` in a clone and `parletto_parletto_storage` in the `parletto/` directory of the prebuilt-image steps. Run `docker volume ls` to find it. `.env.example` sets `DISABLE_SSL=true` so the app works over plain HTTP on localhost. On a real server, delete that line and serve HTTPS (see [TLS](DEPLOYMENT.md#tls)). Without R2 credentials, uploaded avatars, organization icons and attachments are stored in the same volume and served by the app (see below). After the first boot, [check your install](#check-your-install).

**Since v0.1.3.** Email without encrypted credentials, the "Copy link" button and the password-reset command described below are new in v0.1.3. On v0.1.2 and earlier, email works only through an `smtp` section in encrypted credentials (see [step 2](#2-create-production-credentials)). The `SMTP_*` variables are ignored, and without credentials sending an invitation fails with "An unexpected error occurred". The invitation is saved anyway: when the person signs up with that email, it is listed under "Organizations You're Invited To" with an "Accept Invitation" button. There is no "Copy link" button and no command to reset a password.

Owners can also share one invite link for everyone instead of inviting each email: Organization Settings → Members → "Invite links" creates a link that expires after 1 day, 7 days, 30 days or never, with an optional maximum number of uses. Copy it when it is created: only a digest of it is stored, so it is shown once. The list shows each link's uses and revokes it. Anyone opening the link while signed in joins the organization with one click (a member just lands in it). Signed out, they sign up through the link, or log in and come back to it, and join. With `PARLETTO_SIGNUP=invite_only` a valid invite link counts as an invitation for sign-up, whatever the email. A revoked, expired or used-up link says "This invite link is no longer valid".

Email is optional. Without it, Parletto does not send invitation, password-reset or away emails: Settings → Notifications says away emails are off, the members page tells you to share the sign-up link with people you invite ("Copy link" on each pending invitation copies it again later), and the forgot-password screen says email is not configured and to ask the person who runs the server. That person can [reset the password](#reset-a-users-password) from the command line. To send email, uncomment the `SMTP_*` lines in `.env` and run `docker compose up -d` (`docker compose restart` does not reload `.env`; see [Email (SMTP)](DEPLOYMENT.md#email-smtp)).

`public/robots.txt` asks search engines not to crawl the instance, so its login and signup pages stay out of search results. To allow crawling, change the file in a fork or mount your own over `/rails/public/robots.txt`.

#### Your first 10 minutes

**Since v0.1.3.** On v0.1.2 and earlier you sign up and then create the organization on the next page.

1. **Create the admin and the workspace.** On a fresh install every page leads to "Set up Parletto". Enter a workspace name and your account. You become the owner of that workspace and the server's first account (with `PARLETTO_SIGNUP=invite_only`, the one that can always create organizations), and you land in the workspace. Once an account exists the page is the normal sign-up, so do this before you share the address.
2. **Create channels and pick the defaults, before you invite anyone.** Every workspace starts with a General channel, which everyone who joins is added to. "Create a channel" in the workspace's "Get started" card adds more: type the name, click "Create", then add people or click "Skip". Organization Settings → Default channels picks the channels people are added to when they join, besides General. Someone who joined before you picked a channel is not added to it, but can join any public channel themselves.
3. **Invite people.** Organization Settings → Members (the gear at the bottom left, or "Invite your team" in the "Get started" card). Without email, the quickest way is an invite link: under "Invite links" click "Create invite link", then "Copy invite link" (it is shown only once) and send it to your team however you like. Whoever opens it clicks "Sign up to join", creates an account and lands in the workspace, and what they post in General shows up in your window as they send it. You can also invite by email: without SMTP nothing is sent, so copy each invitation's link and send it yourself. The card ticks "Invite your team" once someone has joined, and shows how many invitations are still pending until then.
4. **Set up mail**, so invitations and password resets reach people (until you do, the "Get started" card lists this step): set `SMTP_ADDRESS`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `SMTP_FROM` and `ACTION_MAILER_HOST` in `.env` (see [Environment variables](#environment-variables)), then `docker compose up -d`. Any SMTP service works. For Resend, that is `SMTP_ADDRESS=smtp.resend.com`, `SMTP_USERNAME=resend` and an API key as `SMTP_PASSWORD`, sending from a domain verified in Resend.
5. **Set up backups.** The data lives in the storage volume (and the `parletto_postgres` volume with [PostgreSQL](#use-postgresql)): back it up on a schedule as in [Back up and restore](#back-up-and-restore), keep a copy of `.env` with the backups, and try a restore once.

Then [check your install](#check-your-install).

### Check your install

**Since v0.1.3.** `docker compose exec web bin/rails parletto:doctor` (`docker exec parletto ...` with `docker run`) checks the credentials, whether the data was written under this `SECRET_KEY_BASE` (one two-factor secret and one file link in a message, a FAIL after restoring a backup under a new key, a WARN while they read only under `SECRET_KEY_BASE_PREVIOUS`; OK when there is nothing encrypted yet), the host in invitation and reset links (`ACTION_MAILER_HOST`), email, whether HTTPS and Web Push are set up, the storage volume and free space, the R2 bucket if you use one, pending migrations (how many, and how to run them), the SQLite databases and the background jobs, and whether a newer release is out (see [Are you up to date?](UPGRADING.md#are-you-up-to-date); `PARLETTO_UPDATE_CHECK=0` skips it). It prints OK, WARN or FAIL with a fix for each, changes nothing and sends no email. It exits non-zero when something FAILs, so a script or monitor can run it. On a fresh quick start, Mail, Host, HTTPS and Last backup are warnings (`0 failures, 4 warnings`): without SMTP no email is sent, the links Parletto shows in the app use the address you opened it at, and `DISABLE_SSL=true` is fine on http://localhost. The HTTPS warning says secure cookies and HSTS are off, and that browsers allow notifications when Parletto is closed only on https:// or http://localhost, so on http://localhost they work. Set `ACTION_MAILER_HOST` to that address when you set up email, or Host becomes a FAIL. A `localhost` address is a FAIL too, because links in mail would only work on the server itself, except with `DISABLE_SSL=true`: a local trial that captures mail, for example with Mailpit, gets a Host warning instead. In production with HTTPS on, a second Push line opens a connection (no request) to port 443 of the Google, Mozilla and Apple push services and WARNs, never FAILs, naming any it can't reach; set `PARLETTO_DOCTOR_OFFLINE=1` to skip it and the release check on an offline or air-gapped server. With Docker Compose a Last backup line WARNs when [`bin/backup`](#back-up-and-restore) hasn't run for 2 days, or never has (`bin/backup` records each backup's time in the volume).

The same checks are in the app, in Organization settings → **Server health**: one row per check with a green, amber or red dot, a "How to fix" link for each warning or failure, and "Run checks again". The owner of the server's only organization sees it. On a server with several organizations, list the people who may see it in `PARLETTO_SERVER_ADMINS`.

### Something not working?

1. **Run the doctor** as in [Check your install](#check-your-install): `docker compose exec web bin/rails parletto:doctor` (`docker exec parletto bin/rails parletto:doctor` with `docker run`). Its first lines name the version and commit, Ruby, Rails, Node, the database, the architecture and how Parletto is installed, and each check below them says how to fix what it finds. It replaces email addresses with `c***@example.com` and prints no secrets, so you can paste its output as it is. `REDACT=0` before the command shows the full addresses.
2. **Read the log.** `docker compose logs --tail 200 web` (`docker logs --tail 200 parletto` with `docker run`) shows the latest requests and errors. Add `-f` and reproduce the problem to watch it happen. With `bin/dev`, the log is in the terminal and in `log/development.log`.
3. **Open an issue** with the [bug report template](https://github.com/Graffic-Applications/parletto-core/issues/new?template=bug_report.md), which Settings also links to as "Report a problem" under the version. Paste the doctor output, say how you installed Parletto and which browser or app you use, and give the steps, what you expected and what happened, with a screenshot. That is usually enough for a fix without a follow-up question.

For a security vulnerability, don't open an issue: report it privately as [SECURITY.md](SECURITY.md) describes.

### Upgrade

[UPGRADING.md](UPGRADING.md) has the steps: back up with `bin/backup`, `docker compose pull` (or `git checkout` the new version and `docker compose build`), `docker compose up -d`, which runs the migrations when the container starts, then check with `parletto:doctor`. It also covers how to tell whether you are up to date, pinning a version tag instead of `latest`, rolling back, and what each version changes for an upgrade (v0.1.1 → v0.1.2 → v0.1.3 → v0.1.4 → v0.1.5 → v0.1.6 → v0.1.7 → v0.1.8 → v0.1.9 → v0.1.10 → v0.1.11 → v0.1.12 → v0.1.13 → v0.1.14 → v0.1.15 → v0.1.16 → v0.1.17 → v0.1.18 → v0.1.19 → v0.1.20 → v0.1.21 → v0.1.22 → v0.1.23 → v0.1.24 → v0.1.25 → v0.1.26 → v0.1.27 → v0.1.28 → v0.1.29 → v0.1.30 → v0.1.31 → v0.1.32 → v0.1.33 → v0.1.34 → v0.1.35 → v0.1.36 → v0.1.37 → v0.1.38 → v0.1.39 → v0.1.40 → v0.1.41 → v0.1.42 → v0.1.43 → v0.1.44 → v0.1.45 → v0.1.46 → v0.1.47 → v0.1.48 → v0.1.49 → v0.1.50 → v0.1.51).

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
0 3 * * * cd /home/you/parletto-core && mkdir -p backups && bin/backup --keep 30 >> backups/cron.log 2>&1
```

The `>> backups/cron.log 2>&1` keeps what each run printed. A server usually has no mail set up for cron, and without the redirect a nightly backup that fails leaves no trace. `tail backups/cron.log` shows the last run: it ends with `Backup written to ...` or with the error. `--keep` never deletes the log.

`bin/backup` makes a consistent copy of each database (`production.sqlite3`, plus the cache, queue and cable databases) with SQLite's `.backup` inside the container, copies them and the uploads stored on local disk into `backups/<YYYYMMDD-HHMMSS>/`, and prints the backup's size and path. With `--archive` it packs that directory into one file, `backups/<YYYYMMDD-HHMMSS>.tar.gz`, which is easier to copy off the server (`--archive --keep 30` works in the cron line too). With [PostgreSQL](#use-postgresql), the main database is a `pg_dump` from the `db` service instead, `production.pgdump`, next to the other three SQLite databases. If any step fails it exits non-zero and keeps nothing. A `tar: ./1/fi/1/files: file changed as we read it` line before `Backup written to ...` means an upload landed during the copy; the backup is still complete. `--keep N` then deletes all but the newest N backups, counting directories and archives together; without it every backup is kept. It only ever deletes directories and `.tar.gz` files named like a backup. `BACKUP_DIR=/mnt/backups bin/backup` writes somewhere else. Uploads stored in R2 are not in the volume. Back those up separately, and keep copies of the backups off the server.

A backup does not include `.env`. Keep a copy of it off the server too, in a password manager or wherever you keep secrets, because restoring on a new server needs its `SECRET_KEY_BASE`. Its `COMPOSE_FILE` and `POSTGRES_PASSWORD` lines, and `RAILS_MASTER_KEY` with `production.yml.enc` if you use credentials, matter as well.

To restore on a new server, prepare it as in [Prepare a server](#prepare-a-server), copy the backup onto it, and install the release the backup was made on, with the saved `.env` in place of a new one:

- **With the prebuilt image:** follow [Use the prebuilt image](#use-the-prebuilt-image) with that release's tag in the URLs (and fetch `docker-compose.postgres.yml` too if `.env` has `COMPOSE_FILE`), but put the saved `.env` in the directory instead of fetching `.env.example` and adding a new `SECRET_KEY_BASE`. Download `bin/backup` and `bin/restore` with the commands at the end of this section, then run `docker compose up -d`. If the saved `.env` has no `PARLETTO_IMAGE` line, add the release's first (`PARLETTO_IMAGE=ghcr.io/graffic-applications/parletto-core:v0.1.51` for v0.1.51): `latest` can be a newer release than the backup, which `bin/restore` then stops on as described below for a backup from an older release.
- **In a clone:** clone the repository and `git checkout` the release's tag (a fresh clone is on `main`), put the saved `.env` in place, and run `docker compose up -d --build`, which builds the image from source.

Then run `bin/restore` with the backup. It replaces the new install's empty databases, so the accounts, messages, files and pending invitations and invite links are back as they were. With a new `SECRET_KEY_BASE` the restore still works, but everyone is signed out and has to turn on notifications again. Two-factor sign-in secrets can't be read, so those members need a recovery code. Putting the backup's key in `SECRET_KEY_BASE_PREVIOUS` avoids all but the notifications (see [Change SECRET_KEY_BASE](DEPLOYMENT.md#change-secret_key_base)). Until the first `bin/backup` on the new server, the Last backup line of `parletto:doctor` and Server health warns `Restored from the <YYYYMMDD-HHMMSS> backup ...; no backup made on this server since`, so add the cron line above there too.

`bin/restore` takes a backup directory or an archive from `--archive`, which it unpacks next to itself and deletes again when it is done. It asks you to type `restore` first (`--yes` skips that, for scripts) and refuses a backup that has neither a SQLite `production.sqlite3` nor a `production.pgdump`, or one of a SQLite install on a PostgreSQL one and the other way round. It stops the app, replaces the databases in the volume with the backup's (with PostgreSQL, it also empties the database and loads the dump with `pg_restore`), copies the backed-up uploads back in, gives the files to the app's `rails` user and starts the app, waiting until it is healthy. Anything written since the backup is lost. Before it starts the app, it checks that the backup was written under this install's `SECRET_KEY_BASE` with `bin/rails parletto:key_check`, which decrypts one two-factor secret and verifies the signed link of one file in a message. If they don't match, it prints `Restored <backup>, but this database was written under a different SECRET_KEY_BASE; put the old one back in .env before anyone signs in or edits`, leaves the app stopped (with `--no-start` too) and exits 1. The restored files stay in place, so put the old `SECRET_KEY_BASE` back in `.env` and run `docker compose up -d`. If you changed the key on purpose, put the old one in `SECRET_KEY_BASE_PREVIOUS` in `.env` and run `docker compose up -d`: the check passes with a WARN until the optional cleanup in [Change SECRET_KEY_BASE](DEPLOYMENT.md#change-secret_key_base) has run, and the variable can go once `parletto:key_check` reports the current key alone. If the old one is gone, start the app, take a fresh `bin/backup`, then re-sign the file links in messages with `docker compose exec web bin/rails runner 'AttachmentEmbedBackfill.run(logger: method(:puts))'`. Members with two-factor sign-in on then sign in with a recovery code, turn it off and set it up again. `parletto:doctor` and Server health show the same check as a Secret key FAIL until both are done. A backup from an older release stops at this check with `The check itself failed (... no such column ...)`, because its migrations haven't run yet: start the app with `docker compose up -d`, which runs them, then run `docker compose exec web bin/rails parletto:key_check`. It also restores a `storage-<time>` copy of the whole volume made by the manual steps of earlier versions.

**Since v0.1.3.** In a clone they are in `bin/`. A clone still on v0.1.2 gets them by checking out the new version, as in [UPGRADING.md](UPGRADING.md#1-back-up) step 1; don't download them into it. If you only downloaded `docker-compose.yml`, put them next to it:

```bash
mkdir -p bin
curl -fsSL -o bin/backup https://raw.githubusercontent.com/Graffic-Applications/parletto-core/main/bin/backup
curl -fsSL -o bin/restore https://raw.githubusercontent.com/Graffic-Applications/parletto-core/main/bin/restore
chmod +x bin/backup bin/restore
```

[DEPLOYMENT.md](DEPLOYMENT.md#backups) covers what else to back up.

Organization owners can also export an organization as JSON from Settings → Details: its members, its user groups, its channels, and the messages the owner can read (public channels, plus private channels and DMs they are in), with uploads linked by URL rather than included and polls left out.

### Reset a user's password

**Since v0.1.3.** On v0.1.2 and earlier it fails with `Don't know how to build task 'parletto:reset_password'`.

Without SMTP, people who forget their password cannot reset it themselves. Run this from the directory that holds `docker-compose.yml`, with their email address:

```bash
docker compose exec web bin/rails parletto:reset_password EMAIL=ana@example.com
```

It signs that user out of every session and prints a one-time link to choose a new password. Send them the link. It expires in 15 minutes and stops working once used. You never see or type the new password, so it stays out of your shell history. If no user has that email, the command says so and exits with status 1.

The link uses `ACTION_MAILER_HOST` from `.env`. If that is not set, the command warns you. In that case set the address people open in their browser, for example `docker compose exec web bin/rails parletto:reset_password EMAIL=ana@example.com BASE_URL=http://localhost:3000`. With `docker run`, use `docker exec parletto bin/rails parletto:reset_password EMAIL=...`.

### Server commands

Run these with `docker compose exec web bin/rails ...` from the directory that holds `docker-compose.yml` (`docker exec parletto bin/rails ...` with `docker run`). Quote a task with brackets, as some shells read them.

| Task | What it does |
|------|--------------|
| `parletto:doctor` | Checks the configuration and prints OK, WARN or FAIL for each part. See [Check your install](#check-your-install). |
| `parletto:key_check` | Only the doctor's Secret key check: exits 1 if the database was written under a different `SECRET_KEY_BASE`. `bin/restore` runs it. See [Back up and restore](#back-up-and-restore). |
| `parletto:reset_password EMAIL=...` | Prints a one-time password reset link. See [Reset a user's password](#reset-a-users-password). |
| `"parletto:two_factor:reset[EMAIL]"` | Turns off two-factor sign-in for someone who lost their app and recovery codes. See [docs/security.md](docs/security.md#two-factor-sign-in). |
| `"parletto:feedback:list[SINCE]"` | Prints what people sent with Send feedback after SINCE, an ISO date such as `2026-11-01` or `7d` for the last 7 days (the default), one block each. See [docs/self-hosting.md](docs/self-hosting.md#feedback-from-your-members). |
| `parletto:db:move_to_postgres` | Copies the SQLite database into an empty PostgreSQL one. See [Move from SQLite to PostgreSQL](#move-from-sqlite-to-postgresql). |
| `"parletto:import:parletto[ORG_SLUG,FILE]"` | Imports a Parletto organization export. See [docs/self-hosting.md](docs/self-hosting.md#import-a-parletto-export). |
| `"parletto:import:slack[ORG_SLUG,EXPORT]"` | Imports a Slack workspace export, the zip or its folder. See [docs/slack-import.md](docs/slack-import.md). |

### Manual setup with `docker run`

These steps build and run the image by hand and add encrypted credentials for SMTP and Cloudflare R2. Use them on a production server, or carry the same settings over to `docker-compose.yml`.

### 1. Build the image

```bash
git clone https://github.com/Graffic-Applications/parletto-core.git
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

You now have `production.yml.enc`, the encrypted settings, and `production.key`, the master key. Back up both and keep the key private. To change settings later, write a new `production.yml` and rerun the `docker run` command. You can add SMTP settings for invitation and password-reset emails the same way, or, since v0.1.3, set the `SMTP_*` environment variables instead (see [DEPLOYMENT.md](DEPLOYMENT.md#email-smtp)). `config/credentials.example.yml` lists every key.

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
  --log-opt max-size=10m --log-opt max-file=5 \
  -v parletto_storage:/rails/storage \
  -v ~/parletto-secrets/production.yml.enc:/rails/config/credentials/production.yml.enc:ro \
  -e RAILS_MASTER_KEY="$(cat ~/parletto-secrets/production.key)" \
  -e TLS_DOMAIN=chat.example.com \
  -e ACTION_MAILER_HOST=chat.example.com \
  -e SOLID_QUEUE_IN_PUMA=true \
  parletto
```

The `--log-opt` flags keep the newest 50 MB of the log. Without them Docker keeps all of it, about 2 GB a week for a busy team (`docker-compose.yml` sets the same). Keep `-e SOLID_QUEUE_IN_PUMA=true`. It starts the job runner, which closes polls, fetches link previews, sends password-reset emails, delivers reminders and "Send later" messages and deletes abandoned uploads. If you leave it out, run `bin/jobs` in a second container instead (see [Background jobs](DEPLOYMENT.md#background-jobs-required)).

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
| `SECRET_KEY_BASE` | Without credentials | Signs sessions and cookies, and (without `active_record_encryption` credentials) derives the key that encrypts two-factor sign-in secrets. It overrides `secret_key_base` in the credentials. Keep it stable, because changing it signs everyone out and members with two-factor sign-in on must use a recovery code and set it up again, unless the old value is in `SECRET_KEY_BASE_PREVIOUS`. |
| `SECRET_KEY_BASE_PREVIOUS` | No | After you change `SECRET_KEY_BASE` on purpose, the old value. What was signed or encrypted under it keeps working (sessions, file links in messages, two-factor secrets, webhook tokens), and new data uses the new key only. Remove it once `parletto:key_check` reports the current key alone. See [Change SECRET_KEY_BASE](DEPLOYMENT.md#change-secret_key_base). |
| `DISABLE_SSL` | No | Set to `true` to stop forcing HTTPS. Use it only for a trial on http://localhost or behind a proxy that serves the app over plain HTTP. |
| `TLS_DOMAIN` | Recommended | Domain(s) Thruster gets a Let's Encrypt certificate for. Leave it unset if a reverse proxy in front of the container terminates TLS. |
| `HTTP_READ_TIMEOUT` / `HTTP_WRITE_TIMEOUT` | No | Seconds Thruster gives an upload to arrive and a download to be sent before it cuts the connection. The image sets both to `300`, enough for a 50 MB attachment at about 1.4 Mbit/s; Thruster's own default is `30`. |
| `SOLID_QUEUE_IN_PUMA` | Yes, or run `bin/jobs` | Set to `true` to run the job runner inside the web process, as `docker-compose.yml` already does. Otherwise run `bin/jobs` in a second container with the same volume. Without a job runner, polls never close or post results, link previews never appear, password-reset emails are not sent, reminders and "Send later" messages never arrive, away emails are never sent, and abandoned uploads are never deleted. See [DEPLOYMENT.md](DEPLOYMENT.md#background-jobs-required). |
| `ACTION_MAILER_HOST` | For email | Host used in links in invitation, password-reset and away emails. Defaults to `example.com`. |
| `SMTP_ADDRESS` | For email | **Since v0.1.3** (on v0.1.2 and earlier, use the `smtp` credentials). SMTP server, for example `smtp.example.com`. Without it (or an `smtp` section in the credentials), no email is sent. |
| `SMTP_PORT` | No | **Since v0.1.3.** Defaults to `587`. STARTTLS is used when the server offers it. |
| `SMTP_USERNAME` / `SMTP_PASSWORD` | For email | **Since v0.1.3.** SMTP login. Leave unset for a relay that needs none. |
| `SMTP_AUTHENTICATION` | No | **Since v0.1.3.** `plain` (default when a user name is set), `login` or `cram_md5`. |
| `SMTP_FROM` | For email | **Since v0.1.3.** Sender address for all emails. Defaults to `noreply@example.com`. |
| `PARLETTO_SIGNUP` | No | **Since v0.1.3**; v0.1.2 and earlier ignore it and leave sign-up open. `open` (default) lets anyone sign up and create organizations. `invite_only` allows the first account, then only people with a pending invitation for their email (from the link in the invitation) or a valid invite link from Organization Settings → Members (any email; it joins them to that organization). Only organization owners and the first account can then create organizations. Set it on any server on a public domain. See [DEPLOYMENT.md](DEPLOYMENT.md#close-sign-up-on-a-public-domain). |
| `PARLETTO_AWAY_MINUTES` | No | **Since v0.1.3.** Minutes without an open Parletto tab or request before a member counts as away and can get an email about unread DMs and mentions. Defaults to `30`. See [docs/self-hosting.md](docs/self-hosting.md#away-emails-about-unread-dms-and-mentions). |
| `PARLETTO_DIGEST_HOURS` | No | **Since v0.1.3.** At most one of those emails per member and organization in this many hours. Defaults to `24`. |
| `APNS_KEY_ID` / `APNS_TEAM_ID` / `APNS_KEY` | For iOS app notifications | **Since v0.1.3.** An APNs token key from the Apple Developer account: its key ID, the team ID, and the `.p8` file's contents (or its path in `APNS_KEY_PATH`). Set all three and the iOS app can notify; leave them unset and nothing is sent to Apple. `APNS_TOPIC` is the app's bundle ID (default `com.parletto.app`); `APNS_ENVIRONMENT=sandbox` for development builds of the app. See [docs/mobile.md](docs/mobile.md#notifications). |
| `FCM_SERVICE_ACCOUNT` | For Android app notifications | **Since v0.1.3.** The JSON key of a Firebase service account allowed to send messages (or its path in `FCM_SERVICE_ACCOUNT_PATH`). Unset, nothing is sent to Firebase. |
| `DATABASE_URL` | No | **Since v0.1.3.** A `postgres://user:password@host:5432/database` URL keeps the main database in PostgreSQL instead of `storage/production.sqlite3`. `docker-compose.postgres.yml` sets it. See [Use PostgreSQL](#use-postgresql). |
| `COMPOSE_FILE` / `POSTGRES_PASSWORD` | For PostgreSQL | **Since v0.1.3.** `COMPOSE_FILE=docker-compose.yml:docker-compose.postgres.yml` adds the `db` service. `POSTGRES_PASSWORD` is its password, in hex (`openssl rand -hex 32`). Set both in `.env`. |
| `PARLETTO_SERVER_ADMINS` | No | Comma-separated emails of the people who see Settings → [Server health](#check-your-install), whatever their role, for example `ada@example.com,bo@example.com`. Without it, only the owner of the server's only organization sees it, and on a server with several organizations nobody does. |
| `RAILS_LOG_LEVEL` | No | Defaults to `info`. |
| `WEB_CONCURRENCY` / `RAILS_MAX_THREADS` / `JOB_CONCURRENCY` | No | Puma workers, threads per worker, and Solid Queue processes. |

No Redis or external database is needed: SQLite is the default, and PostgreSQL is optional. R2 and CDN settings live in the credentials. SMTP can be set in the credentials or, since v0.1.3, with the `SMTP_*` variables above; a variable that is set wins over the matching credentials key. [DEPLOYMENT.md](DEPLOYMENT.md) covers TLS options, email, backups, upgrades and troubleshooting.

## More documentation

- [Running Parletto day to day](docs/operations.md): the memory curve to expect, container logs and their cap, what fills the disk, failed background jobs, and what to restart on an error.
- [Import from Slack](docs/slack-import.md): import a workspace export's public channels, members, messages, threads and reactions into an existing organization with `bin/rails "parletto:import:slack[ORG_SLUG,/path/to/export]"`.
- [Import a Parletto export](docs/self-hosting.md#import-a-parletto-export): move an organization between servers, for example from app.parletto.com to your own.
- [Notifications when Parletto is closed](docs/self-hosting.md#notifications-when-parletto-is-closed): Settings → Notifications subscribes a browser to Web Push, which needs HTTPS and outbound access to the browser vendor's push service.
- [Incoming webhooks](docs/integrations.md#incoming-webhooks): scripts, CI and monitoring can post into a channel, and Slack-format payloads work too.
- [Outgoing webhooks](docs/integrations.md#outgoing-webhooks): have new messages pushed to your server instead of polling.
- [Bots and the API](docs/integrations.md#bots-and-the-api): bots read messages, reply in threads, react and edit and delete their own messages through `/api/v1`. [docs/bots-api.md](docs/bots-api.md) lists every endpoint, with curl examples.
- [Two-factor sign-in](docs/security.md#two-factor-sign-in): people turn it on with an authenticator app, an owner can make it mandatory for an organization, and whoever runs the server can turn it off for someone who lost both their app and all their recovery codes.
- [Audit log](docs/security.md#audit-log): owners can filter the audit log and download it as CSV.
- [Reporting and blocking](docs/security.md#reporting-and-blocking): members report a message or a person to the organization's owners, who review them in Settings → Reports, and block someone so their messages collapse and their DMs stop reaching them.
- [Deleting an account](docs/security.md#deleting-an-account): people delete their own account from Settings → About Me; it is anonymized rather than removed, so conversations stay readable.
- [Mobile apps](docs/mobile.md), [Cloudflare R2 setup](docs/r2-setup.md) and [DEPLOYMENT.md](DEPLOYMENT.md) for production.

## Contributing

Bug reports and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request, and run `bin/ci` before pushing. Before a release tag, maintainers also run `bin/compose-smoke`, which checks the Docker Compose first run end to end (see [Releasing](CONTRIBUTING.md#releasing)). Everyone taking part is expected to follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## Security

Do not report vulnerabilities in public issues. Email them privately as described in [SECURITY.md](SECURITY.md).

## License

Parletto is released under the [MIT License](LICENSE). Third-party icons and components copied into the repository keep their own notices in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
