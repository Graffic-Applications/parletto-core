# Upgrading Parletto

This guide is for a Docker Compose install from the README's [Self-host with Docker](README.md#self-host-with-docker), with the prebuilt image or a source build. For a `docker run` install see [DEPLOYMENT.md](DEPLOYMENT.md#upgrades). It applies to every version; [Version notes](#version-notes) lists what to expect from each one.

In short: [check your version](#are-you-up-to-date), [back up](#1-back-up), get the new version, `docker compose up -d`, [check that it worked](#5-check-the-install). If something goes wrong, [roll back](#roll-back).

- [Are you up to date?](#are-you-up-to-date)
- [Releases, `latest` and `main`](#releases-latest-and-main)
- [Upgrade step by step](#upgrade-step-by-step)
- [Pin a version](#pin-a-version)
- [Roll back](#roll-back)
- [Version notes](#version-notes)

## Are you up to date?

- **Settings** shows the version under Logout in its menu, for example `Parletto v0.1.30` or `Parletto v0.1.30+unreleased (9f9baa1)`. `+unreleased` means a build of `main` after that release, and the part in brackets is the commit. Settings shows the version only after v0.1.2, so if there is none you are on v0.1.2 or earlier. `docker compose images web` shows the image you run.
- **`docker compose exec web bin/rails parletto:doctor`** prints the same version in its header. Its `Version` line compares it with the [latest release](https://github.com/Graffic-Applications/parletto-core/releases): `OK` when you run it (or a newer build of `main`), `WARN` when a newer release is out. If it can't ask GitHub, for example on a server without internet access, it says `Could not check for a newer release` and stays `OK`. It is one anonymous request to the GitHub API with a 3-second timeout, and it sends nothing about your install. `PARLETTO_UPDATE_CHECK=0` (or `PARLETTO_DOCTOR_OFFLINE=1`) turns it off: `docker compose exec -e PARLETTO_UPDATE_CHECK=0 web bin/rails parletto:doctor`, or put the variable in `.env`. The doctor is new in v0.1.3; v0.1.2 and earlier don't have it.
- **Organization settings** shows server admins a "Parletto X is available" banner when a newer release is out, with links to these steps and the release notes (see [Update notice](docs/self-hosting.md#update-notice)). The server makes the same request at most once a day, never the browser. `PARLETTO_UPDATE_CHECK=0` turns this off too, and then Parletto never asks GitHub by itself.

## Releases, `latest` and `main`

Releases are tagged `vX.Y.Z`. Images are published to `ghcr.io/graffic-applications/parletto-core` only for releases, tagged with the version (for example `v0.1.4`) and `sha-<commit>`. `latest` points at the newest published release. Read [CHANGELOG.md](CHANGELOG.md) or the [releases page](https://github.com/Graffic-Applications/parletto-core/releases) for what changed before you upgrade.

Images for v0.1.3 and later are public at `ghcr.io/graffic-applications/parletto-core`: `docker compose pull` needs no login. Up to v0.1.9 they are `linux/amd64` only; from v0.1.10 on they are `linux/amd64` and `linux/arm64`, so an arm64 host can drop `DOCKER_DEFAULT_PLATFORM=linux/amd64` from `.env` when it upgrades. Images before v0.1.3 stay at the old address, `ghcr.io/grafficmedia/parletto-core`, which has only v0.1.1. There is no `v0.1.2` image, and `main` is only available as a source build, as in the README's [Build the image from source](README.md#build-the-image-from-source).

## Upgrade step by step

Run these from the directory that holds `docker-compose.yml`.

### 1. Back up

Run `bin/backup` (see [Back up and restore](README.md#back-up-and-restore)). It copies every database and the uploads stored on local disk into `backups/<YYYYMMDD-HHMMSS>/` while the app keeps running (`--archive` writes one `.tar.gz` file instead). Uploads stored in R2 are not in the volume. Back those up separately.

The upgrade also needs free space for the backup and the new image (about 1 GB). Check with `df -h` on a server. With Docker Desktop, images and volumes share one virtual disk, so run `docker run --rm alpine df -h /` and `docker system df`. When that disk is full, the new version cannot start (see step 4).

**On v0.1.2 and earlier there is no `bin/backup`.**

- If you build from source, do step 2's `git fetch --tags` and `git checkout` first and then run `bin/backup`. Checking out the new code doesn't touch the running app, which keeps its image until you build and start the new one. Don't download the scripts into `bin/` of a clone, because `git checkout` then stops with `The following untracked working tree files would be overwritten by checkout: bin/backup bin/restore`. If that happened, delete the two files and run the checkout again; the new version brings them.
- If you only downloaded `docker-compose.yml`, download the scripts next to it as in [Back up and restore](README.md#back-up-and-restore).

### 2. Get the new version

**With the prebuilt image**, run `docker compose pull`. If you [pinned](#pin-a-version) a version, change the tag first. The new release may also bring a new `docker-compose.yml` and `.env.example`. Compare yours with the ones at the new tag (`https://raw.githubusercontent.com/Graffic-Applications/parletto-core/vX.Y.Z/docker-compose.yml`) and copy over what you want. Your `.env` is never replaced.

**If you build from source**, check out the new version and build it:

```bash
git fetch --tags
git checkout vX.Y.Z    # a release, or: git switch main && git pull
PARLETTO_REVISION=$(git rev-parse --short HEAD) docker compose build
```

- A plain `git pull` stops with `You are not currently on a branch` once you have checked out a tag, which is also where rolling back leaves you.
- If `git checkout` stops with `Your local changes to the following files would be overwritten by checkout: docker-compose.yml`, you edited the compose file (for example its ports or the credentials mount), and the new version changes it too. Move your changes into a `docker-compose.override.yml` next to it, as [DEPLOYMENT.md](DEPLOYMENT.md#docker-compose) shows, then run `git checkout -- docker-compose.yml` and the checkout again. `git diff docker-compose.yml` shows what you changed.
- If the build stops at `npm ci` with a network error such as `ERR_SOCKET_TIMEOUT`, run `docker compose build` again until it ends without an error, and only then go on to step 3. The running app is untouched until then; a `docker compose up -d` after a failed build just starts the old version again.
- `docker compose build` replaces the image tag this install uses (`PARLETTO_IMAGE` if `.env` sets it, otherwise `ghcr.io/graffic-applications/parletto-core:latest`). To rehearse an upgrade next to a running install, do it in a second clone whose `.env` sets its own `PARLETTO_IMAGE` and `COMPOSE_PROJECT_NAME` (for example `parletto-core:rehearsal` and `rehearsal`), so neither the running install's image nor its containers and volume are touched. Put the project name in `.env` rather than passing `-p`: `bin/backup` and `bin/restore` run plain `docker compose`, so they never see a `-p` and stop with `the web service is not running`. On v0.1.2 and earlier, which ignore `PARLETTO_IMAGE`, also add the override from [Roll back](#roll-back) before the first build.
- `backups/` is in `.dockerignore`, so backups are not copied into the image. Releases up to v0.1.2 do not ignore it yet, so an image built from one of those tags (for example when you roll back) contains `backups/`. Don't push that image anywhere.

### 3. Start it

Run `docker compose up -d`. Compose replaces the container. When the new container starts the server, `bin/docker-entrypoint` runs `bin/rails db:prepare` first. That creates any missing database and applies the pending migrations of the main database, and the cache, queue and cable databases are created from their schema files if they don't exist yet. Only then does the server boot. Nothing else runs migrations: a `docker compose exec web ...` command or a `bin/jobs` container doesn't.

### 4. Check the logs

Run `docker compose logs web`. Each migration prints `Migrating to <Name> (<version>)` and then `== <version> <Name>: migrated`, and `Server started` follows once they are done. `docker compose ps` should show the container as `healthy` within a minute; a large install upgrading over many versions may take longer (see [Version notes](#version-notes)). Restarting later does not run them again.

- If a migration fails, the error is in the same log and the container keeps restarting without serving requests. [Roll back](#roll-back) and open an issue with the log.
- If every restart stops at `SQLite3::IOException: disk I/O error` during `db:prepare`, the disk is full and nothing was migrated. Free space (step 1) and run `docker compose up -d` again.

### 5. Check the install

- Run `docker compose exec web bin/rails parletto:doctor` (see [Check your install](README.md#check-your-install)). `Migrations` should be `OK` and nothing should `FAIL`. If it says `N pending migrations`, the container did not run them: check step 4's log, then run `docker compose up -d` again. The `Version` line says whether you now run the latest release. The doctor is new in v0.1.3.
- Open Settings: the version under Logout is the one you upgraded to.

## Pin a version

`latest` moves whenever a release is published, so `docker compose pull` can bring a new version you did not plan for. To choose when you upgrade, pin a version tag:

- **On v0.1.3 and later**, set it in `.env`, for example `PARLETTO_IMAGE=ghcr.io/graffic-applications/parletto-core:vX.Y.Z`, then run `docker compose up -d`. Pick a tag that is published (see [Releases, `latest` and `main`](#releases-latest-and-main)) and not older than the one you run, or roll back as below.
- **v0.1.2 and earlier** ignore `PARLETTO_IMAGE`. Put the tag in a `docker-compose.override.yml` next to `docker-compose.yml`:

  ```yaml
  services:
    web:
      image: ghcr.io/grafficmedia/parletto-core:v0.1.1   # the version you run
  ```

To upgrade a pinned install, change the tag and follow the steps above. A source build is pinned by the tag you `git checkout`.

## Roll back

Roll back by restoring the backup from step 1 and starting the old version. Restoring the backup matters: migrations only go forward, and an old version on a migrated database may not start or may break.

- Anything written after the backup, such as new messages, is lost. Files uploaded since then stay in the volume, but nothing links to them. Sessions are in the database too, so anyone who signed in after the backup has to sign in again.
- Rolling back to v0.1.2 or earlier also undoes the file checks described in [Version notes](#v012--v013): files in private channels and DMs open for every member of the organization again until you upgrade.

Replace `20250101-120000` with your backup. Run `bin/restore` before you check out the old version, because v0.1.2 and earlier don't have it. `--no-start` leaves the app stopped, so the new version never opens the restored databases:

```bash
bin/restore --no-start backups/20250101-120000
```

Then put the old version back:

- **Prebuilt image:** set `PARLETTO_IMAGE` (or the override above) to the previous version tag, then `docker compose up -d`.
- **Source build:** `git checkout` the previous tag, run `docker compose build`, then `docker compose up -d`. Start it only once the old image is in place: if `docker compose build` fails, the image tag still holds the new version, and `docker compose up -d` would start it and migrate the restored databases again. Run the build again until it succeeds.

After a source rollback:

- Checking out v0.1.2 or earlier also removes `bin/backup` and `bin/restore` from the clone until you upgrade again.
- The clone is now on a tag, so upgrade it again with `git checkout` as in step 2, not `git pull`.
- The rebuilt old version takes over the image tag, so anything else on the host that runs the same tag without `--build` gets it too. `docker compose pull` would replace it with the published release.
- Releases up to v0.1.2 ignore `PARLETTO_IMAGE` and always tag their build `ghcr.io/grafficmedia/parletto-core:latest`. To roll a second install back to one of them, set its tag in a `docker-compose.override.yml` before you build:

  ```yaml
  services:
    web:
      image: parletto-core:staging   # the PARLETTO_IMAGE value from .env
  ```

  Don't change `image:` in `docker-compose.yml` itself: the next upgrade's `git checkout` would then stop with `Your local changes to the following files would be overwritten by checkout: docker-compose.yml`. The override can stay after you upgrade again, because on `main` it names the same tag as `PARLETTO_IMAGE`.

## Version notes

What you need to know for each step. Upgrading across several versions at once works: `db:prepare` applies every pending migration in order. Read every note between your version and the target. The [CHANGELOG](CHANGELOG.md) has the full list of changes.

### v0.1.0 → v0.1.1

No migrations and no configuration changes. Images are now published only for release tags, and `latest` tracks the newest release.

### v0.1.1 → v0.1.2

No migrations and no configuration changes: the same `docker-compose.yml`, `.env` and volume work. v0.1.2 has no published image, so this upgrade means a source build (`git checkout v0.1.2`, then `docker compose build` and `docker compose up -d`). Neither version has `bin/backup`, so back up by hand as the [v0.1.2 README](https://github.com/Graffic-Applications/parletto-core/blob/v0.1.2/README.md) describes, or get the scripts as in [step 1](#1-back-up).

### v0.1.2 → v0.1.3

This also applies to an upgrade to `main` from v0.1.2 (or v0.1.1). It has 60 new migrations, all applied on the first boot. Some of them rewrite data, which prints a line in the log:

- **Files in messages are relinked** to their messages, so the channel checks on files apply to them: `Relinked 6 attachments in 3 rich texts (0 attachments matched no file)`. "Matched no file" counts attachments whose file could not be found in the message's organization (for example, it was deleted); they are left unchanged. Afterwards, files in private channels and DMs open only for that channel's members.
- **Duplicate channel names are renamed**, because names become unique per organization, ignoring case: `Renamed N duplicate channel names`. The oldest channel keeps its name and a later one gets a number, keeping its own case: next to "design", a later "Design" becomes "Design (2)". A `Renaming channel 3 in organization 1: "Design" -> "Design (2)"` line names each one, and nothing is deleted.
- **Message search is backfilled**: `Backfilled plain text for N messages` and `Marked N messages as having a link`. Then a search index of every message is built, which reads each message once.
- **The first boot takes longer than usual on a large install.** The backfills and the search index read every message, so wait for `Server started` before you decide it is stuck. Docker restarts the container only if it exits, not because it is slow, and the healthcheck allows 30 seconds plus five failed checks before it reports `unhealthy`, which doesn't stop the migrations either.

After the upgrade:

- **Password reset links** sent before the upgrade stop working. Request a new one.
- **Unsent drafts** saved in browsers are dropped once.
- **New settings, all optional.** v0.1.3's `.env.example` documents them: `SMTP_*` (email without encrypted credentials; an `smtp` section in the credentials keeps working), `PARLETTO_SIGNUP=invite_only`, `ACTION_MAILER_HOST`, `PARLETTO_IMAGE`, and push and away-email settings. Without them Parletto behaves as before, except that production without any SMTP configuration sends no email instead of trying SendGrid.
- **Without SMTP**, invitations, password resets and away emails are not sent. Share invite links by hand and reset passwords with `bin/rails parletto:reset_password`; Settings → Notifications tells members that away emails are off.
- **R2 with the asset Worker:** set the Worker's new `APP_ORIGIN` variable and redeploy it, or attachments fail to load (see `workers/asset-auth/README.md`). Installs that keep uploads on local disk have nothing to do.
- **Bots:** some API responses changed. See [Breaking changes and upgrade notes](docs/bots-api.md#breaking-changes-and-upgrade-notes) before you upgrade a server that bots use.
- **Background jobs are required.** `docker-compose.yml` already sets `SOLID_QUEUE_IN_PUMA=true`. If you replaced it with your own, keep that setting (see [DEPLOYMENT.md](DEPLOYMENT.md#background-jobs-required)).
- **Check your install** with `docker compose exec web bin/rails parletto:doctor`, which is new in v0.1.3.
- **Feedback:** a new `feedback_items` table holds what people send with "Send feedback" in their account menu. The migration only adds it. Server admins read it in Settings → Server health, or with `bin/rails "parletto:feedback:list[7d]"`.

### v0.1.3 → v0.1.4

A security release: upgrade soon if your server is reachable from the internet. It has no migrations and no configuration changes, so the same `docker-compose.yml`, `.env` and volume work, and rolling back to v0.1.3 needs no restore. Back up first anyway, as always.

- **Custom clients of `/api/v1`:** writes made with the browser's session cookie now need the page's CSRF token in an `X-CSRF-Token` header, or they get a `422` "Your session expired. Please try again.". The web and mobile apps already send it, and bots that use a bot token (`Authorization: Bearer pbot_…`) are not affected. Only a script or client of your own that signs in and calls the API with the session cookie has to change: read the token from the page's `csrf-token` meta tag and send it, or use a [bot token](docs/bots-api.md) instead.
- **Pasting** into the composer, drafts and sent messages behave as before; HTML is now parsed where it can't run script.
- **websocket-driver** is updated to 0.9.1 for a critical advisory ([GHSA-pf93-24xc-xgxc](https://github.com/advisories/GHSA-pf93-24xc-xgxc)). The image carries it; there is nothing to configure.

### v0.1.4 → v0.1.5

A security release: upgrade soon if your server is reachable from the internet. It has no migrations and no configuration changes, so the same `docker-compose.yml`, `.env` and volume work, and rolling back to v0.1.4 needs no restore. Back up first anyway, as always.

- **Sign-up and first-run JSON:** the `user` object in the answer to signing up (and to setting up a new server) is now just `id`, `name` and `email`; it no longer includes the password hash and two-factor columns. Only a custom client that read other fields from that response would notice.
- **Puma 8.1.3** is a security patch release: request and error log lines escape control characters and invalid UTF-8. The image carries it; there is nothing to configure.

### v0.1.5 → v0.1.6

This also applies to an upgrade to `main` from v0.1.5. It has 1 new migration, applied on the first boot. It only adds two tables, `user_blocks` and `content_reports`, for blocking and reporting (see [Reporting and blocking](docs/security.md#reporting-and-blocking)), and rewrites no data, so the first boot takes no longer than usual. No configuration changes: the same `docker-compose.yml`, `.env` and volume work. Rolling back to v0.1.5 afterwards needs no restore: v0.1.5 ignores the two tables, and their foreign keys clean up after it in the database.

Because it migrates the database, take a backup before you start it. With the prebuilt image:

```bash
bin/backup                 # writes backups/<YYYYMMDD-HHMMSS>/
docker compose pull        # or set PARLETTO_IMAGE=ghcr.io/graffic-applications/parletto-core:v0.1.6 in .env if you pinned
docker compose up -d       # runs the migration, then starts the server
docker compose logs web    # look for "CreateUserBlocksAndContentReports: migrated", then "Server started"
docker compose exec web bin/rails parletto:doctor
```

If you build from source, replace `docker compose pull` with:

```bash
git fetch --tags
git checkout v0.1.6
PARLETTO_REVISION=$(git rev-parse --short HEAD) docker compose build
```

- **websocket-driver 0.9.2** fixes two high-severity advisories in which a client could exhaust the server's memory over its Action Cable connection, and Rack 3.2.9 fixes two multipart parsing advisories. The image carries both; there is nothing to configure.

### v0.1.6 → v0.1.7

It has no migrations and no configuration changes, so the same `docker-compose.yml`, `.env` and volume work, and rolling back to v0.1.6 needs no restore. This also applies to an upgrade to `main` from v0.1.6. Back up first anyway, as always. With the prebuilt image:

```bash
bin/backup                 # writes backups/<YYYYMMDD-HHMMSS>/
docker compose pull        # or set PARLETTO_IMAGE=ghcr.io/graffic-applications/parletto-core:v0.1.7 in .env if you pinned
docker compose up -d       # no migrations to run; starts the server
docker compose logs web    # look for "Server started"
docker compose exec web bin/rails parletto:doctor
```

If you build from source, replace `docker compose pull` with:

```bash
git fetch --tags
git checkout v0.1.7
PARLETTO_REVISION=$(git rev-parse --short HEAD) docker compose build
```

- **Code blocks** in messages and the message box look like GitHub's. Only the stylesheet changed; stored messages are not rewritten.
- **Android apps you build yourself:** `mobile/scripts/build-android-release.sh` builds a signed App Bundle for Google Play (see [mobile/README.md](mobile/README.md#release-build-android)). The server is unaffected.

### v0.1.7 → v0.1.8

This also applies to an upgrade to `main` from v0.1.7. It has 1 new migration, applied on the first boot. It only adds one table, `user_notifications`, for the new Notifications page (invitations to another organization), and rewrites no data, so the first boot takes no longer than usual. No configuration changes are required: the same `docker-compose.yml`, `.env` and volume work. Rolling back to v0.1.7 afterwards needs no restore: v0.1.7 ignores the table, and its foreign keys clean up after it in the database.

Because it migrates the database, take a backup before you start it. With the prebuilt image:

```bash
bin/backup                 # writes backups/<YYYYMMDD-HHMMSS>/
docker compose pull        # or set PARLETTO_IMAGE=ghcr.io/graffic-applications/parletto-core:v0.1.8 in .env if you pinned
docker compose up -d       # runs the migration, then starts the server
docker compose logs web    # look for "CreateUserNotifications: migrated", then "Server started"
docker compose exec web bin/rails parletto:doctor
```

If you build from source, replace `docker compose pull` with:

```bash
git fetch --tags
git checkout v0.1.8
PARLETTO_REVISION=$(git rev-parse --short HEAD) docker compose build
```

- **Invite links that open the apps (optional):** if you build the iOS or Android app for your own server, set `APP_LINKS_ANDROID_PACKAGE`, `APP_LINKS_ANDROID_CERT_SHA256` and `APP_LINKS_IOS_APP_IDS` in `.env` so invitation and `/join/…` links open the app (see `.env.example` and [docs/mobile.md](docs/mobile.md#links-that-open-the-app)). Without them `/.well-known/assetlinks.json` and `/.well-known/apple-app-site-association` answer 404 and links open in the browser, as before.
- **Attachment links** in messages now point at `/uploads/…` on your server, which redirects to a short-lived signed URL. Image, video and audio sources stay on the same storage URLs, and stored messages are not rewritten.

### v0.1.8 → v0.1.9

This also applies to an upgrade to `main` from v0.1.8. It has 1 new migration, applied on the first boot. It only adds one column, `organization_memberships.last_channel_id`, which remembers the channel or DM each member last opened in an organization so switching back reopens it, and rewrites no data, so the first boot takes no longer than usual. No configuration changes are required: the same `docker-compose.yml`, `.env` and volume work. Rolling back to v0.1.8 afterwards needs no restore: v0.1.8 ignores the column, and its foreign key empties it when a channel is deleted.

Because it migrates the database, take a backup before you start it. With the prebuilt image:

```bash
bin/backup                 # writes backups/<YYYYMMDD-HHMMSS>/
docker compose pull        # or set PARLETTO_IMAGE=ghcr.io/graffic-applications/parletto-core:v0.1.9 in .env if you pinned
docker compose up -d       # runs the migration, then starts the server
docker compose logs web    # look for "AddLastChannelToOrganizationMemberships: migrated", then "Server started"
docker compose exec web bin/rails parletto:doctor
```

If you build from source, replace `docker compose pull` with:

```bash
git fetch --tags
git checkout v0.1.9
PARLETTO_REVISION=$(git rev-parse --short HEAD) docker compose build
```

- **Android apps you build yourself:** the Android shell changed (`ParlettoWebView.java`, so Gboard can insert GIFs, stickers and clipboard images), so build and install the app again to get it (see [mobile/README.md](mobile/README.md)). The old build keeps working, without keyboard images. The iOS app is unchanged.

### v0.1.9 → v0.1.10

It has no migrations and no configuration changes, so the same `docker-compose.yml`, `.env` and volume work, and rolling back to v0.1.9 needs no restore. This also applies to an upgrade to `main` from v0.1.9. Nothing runs a migration, but back up first anyway, as always. With the prebuilt image:

```bash
bin/backup                 # writes backups/<YYYYMMDD-HHMMSS>/
docker compose pull        # or set PARLETTO_IMAGE=ghcr.io/graffic-applications/parletto-core:v0.1.10 in .env if you pinned
docker compose up -d       # no migrations to run; starts the server
docker compose logs web    # look for "Server started"
docker compose exec web bin/rails parletto:doctor
```

If you build from source, replace `docker compose pull` with:

```bash
git fetch --tags
git checkout v0.1.10
PARLETTO_REVISION=$(git rev-parse --short HEAD) docker compose build
```

- **arm64 hosts** (Apple Silicon Macs, ARM servers): v0.1.10 is the first release with a prebuilt `linux/arm64` image. Remove `DOCKER_DEFAULT_PLATFORM=linux/amd64` from `.env` before `docker compose pull`, so Docker pulls the native image instead of running the amd64 one under emulation. Keep the line if you pin v0.1.9 or older. On amd64 hosts nothing changes.
- **Android apps you build yourself:** the Android shell changed (`AndroidManifest.xml` declares the camera intents, so Camera in the attach button's new menu can open the camera), so build and install the app again to get it (see [mobile/README.md](mobile/README.md)). Until then, Camera in that menu opens the photo picker. The iOS app is unchanged.

### v0.1.10 → v0.1.11

It has no migrations and no configuration changes, so the same `docker-compose.yml`, `.env` and volume work, and rolling back to v0.1.10 needs no restore. This also applies to an upgrade to `main` from v0.1.10. Nothing runs a migration, but back up first anyway, as always. With the prebuilt image:

```bash
bin/backup                 # writes backups/<YYYYMMDD-HHMMSS>/
docker compose pull        # or set PARLETTO_IMAGE=ghcr.io/graffic-applications/parletto-core:v0.1.11 in .env if you pinned
docker compose up -d       # no migrations to run; starts the server
docker compose logs web    # look for "Server started"
docker compose exec web bin/rails parletto:doctor
```

If you build from source, replace `docker compose pull` with:

```bash
git fetch --tags
git checkout v0.1.11
PARLETTO_REVISION=$(git rev-parse --short HEAD) docker compose build
```

Nothing else changes: the Android and iOS apps need no new build, and an arm64 host that already dropped `DOCKER_DEFAULT_PLATFORM=linux/amd64` for v0.1.10 keeps the native image.

### v0.1.11 → v0.1.12

This also applies to an upgrade to `main` from v0.1.11. It has 2 new migrations, applied on the first boot. Both only add: one creates the `bot_commands` and `command_invocations` tables (bot slash commands), the other adds a `buttons` column to `messages` and creates the `button_clicks` table (buttons on bot messages). They rewrite no data, so the first boot takes no longer than usual. The same `docker-compose.yml`, `.env` and volume work. Rolling back to v0.1.11 afterwards needs no restore: v0.1.11 ignores the new tables and column, though bots' commands and buttons stop showing until you upgrade again.

Because it migrates the database, take a backup before you start it. With the prebuilt image:

```bash
bin/backup                 # writes backups/<YYYYMMDD-HHMMSS>/
docker compose pull        # or set PARLETTO_IMAGE=ghcr.io/graffic-applications/parletto-core:v0.1.12 in .env if you pinned
docker compose up -d       # runs the migrations, then starts the server
docker compose logs web    # look for "CreateBotCommandsAndCommandInvocations: migrated" and "AddButtonsToMessagesAndCreateButtonClicks: migrated", then "Server started"
docker compose exec web bin/rails parletto:doctor
```

If you build from source, replace `docker compose pull` with:

```bash
git fetch --tags
git checkout v0.1.12
PARLETTO_REVISION=$(git rev-parse --short HEAD) docker compose build
```

- **50 MB attachments and timeouts:** attachments can now be up to 50 MB (5 MB before). The image sets Thruster's `HTTP_READ_TIMEOUT` and `HTTP_WRITE_TIMEOUT` to 300 seconds, so a slow upload or download of a big file isn't cut off after Thruster's default 30 seconds. To change them, set either one in `.env` (for example `HTTP_READ_TIMEOUT=600`); a value there wins over the image's.
- **Your own reverse proxy:** if nginx, Caddy, Traefik or a load balancer sits in front of the container, it must accept 50 MB request bodies and allow a slow upload the same time, or it rejects big files before Parletto sees them. For nginx: `client_max_body_size 50m;` (its default is 1 MB) and, for slow links, `proxy_read_timeout 300s;` and `client_body_timeout 300s;`. Caddy and Traefik have no body limit by default. The bundled `docker-compose.yml` with no proxy needs nothing. See [TLS in DEPLOYMENT.md](DEPLOYMENT.md#tls).
- **The "Parletto" sender:** the welcome DMs come from a built-in "Parletto" sender. The first welcome DM creates one user row for it on the server (`parletto@system.parletto.invalid`, flagged as a bot). It is in no organization, isn't listed with the members, gets no email and can't log in. Leave it in place; deleting it only means the next welcome DM creates it again.
- **Android apps you build yourself:** the Android shell changed (`ParlettoWebView.java` takes keyboard images up to 50 MB, from 25 MB), so build and install the app again only if you want Gboard images between 25 and 50 MB (see [mobile/README.md](mobile/README.md)). The old build keeps working, and files from the attach button go up to 50 MB with it already. The iOS app is unchanged.

### v0.1.12 → v0.1.13

This also applies to an upgrade to `main` from v0.1.12. It has 2 new migrations, applied on the first boot. Both only add: one adds a `notification_schedule_hours` column to `users` (each day's own hours in the Custom notification schedule), the other adds a `link_preview_removed_url` column to `messages` and a `link_previews_enabled` column to `organizations` (removing a link preview, and the organization's "Show link previews" switch). They rewrite no data, so the first boot takes no longer than usual, and existing notification schedules are unchanged. The same `docker-compose.yml`, `.env` and volume work. Rolling back to v0.1.12 afterwards needs no restore: v0.1.12 ignores the new columns, so Custom schedules go back to one set of hours for every day and an organization that turned link previews off gets them again, until you upgrade again. Previews their authors removed stay removed.

Because it migrates the database, take a backup before you start it. With the prebuilt image:

```bash
bin/backup                 # writes backups/<YYYYMMDD-HHMMSS>/
docker compose pull        # or set PARLETTO_IMAGE=ghcr.io/graffic-applications/parletto-core:v0.1.13 in .env if you pinned
docker compose up -d       # runs the migrations, then starts the server
docker compose logs web    # look for "AddNotificationScheduleHoursToUsers: migrated" and "AddLinkPreviewSwitches: migrated", then "Server started"
docker compose exec web bin/rails parletto:doctor
```

If you build from source, replace `docker compose pull` with:

```bash
git fetch --tags
git checkout v0.1.13
PARLETTO_REVISION=$(git rev-parse --short HEAD) docker compose build
```

- **Link previews stay on:** every organization starts with "Show link previews" on (Settings → Details), so previews keep working as before. An owner who doesn't want the server fetching linked pages for that organization can turn it off there.

Nothing else changes: no new settings in `.env`, and the Android and iOS apps need no new build.

### v0.1.13 → v0.1.14

This also applies to an upgrade to `main` from v0.1.13. It has 1 new migration, applied on the first boot. It only adds: a new `drafts` table for the unsent composer text that now follows each member to their other devices. It rewrites no data, so the first boot takes no longer than usual. The same `docker-compose.yml`, `.env` and volume work. Rolling back to v0.1.13 afterwards needs no restore: v0.1.13 ignores the table, so drafts stop syncing between devices and each browser keeps only its own copy, until you upgrade again.

Because it migrates the database, take a backup before you start it. With the prebuilt image:

```bash
bin/backup                 # writes backups/<YYYYMMDD-HHMMSS>/
docker compose pull        # or set PARLETTO_IMAGE=ghcr.io/graffic-applications/parletto-core:v0.1.14 in .env if you pinned
docker compose up -d       # runs the migration, then starts the server
docker compose logs web    # look for "CreateDrafts: migrated", then "Server started"
docker compose exec web bin/rails parletto:doctor
```

If you build from source, replace `docker compose pull` with:

```bash
git fetch --tags
git checkout v0.1.14
PARLETTO_REVISION=$(git rev-parse --short HEAD) docker compose build
```

- **Message unfurls need no migration:** a link to another message is looked up for each viewer when it shows and is never stored. The "Show link previews" switch from v0.1.13 covers them too.

Nothing else changes: no new settings in `.env`, and the Android and iOS apps need no new build.

### v0.1.14 → v0.1.15

This also applies to an upgrade to `main` from v0.1.14. It has 2 new migrations, applied on the first boot. They only add: two new tables, `channel_canvases` and `channel_canvas_revisions`, for each channel's shared canvas and its history, and one new index on `active_storage_attachments` for the Files page. They rewrite no data. The index is built over every file attachment, so on an install with a great many files the first boot can take a little longer than usual. The same `docker-compose.yml`, `.env` and volume work. Rolling back to v0.1.14 afterwards needs no restore: v0.1.14 ignores the new tables and the index, so the Canvas tab and the Files page go away (the canvases are kept and come back when you upgrade again), and voice clips already sent show as ordinary attachments: the browser's own audio player without the waveform, or a file link for clips recorded in Safari.

Because it migrates the database, take a backup before you start it. With the prebuilt image:

```bash
bin/backup                 # writes backups/<YYYYMMDD-HHMMSS>/
docker compose pull        # or set PARLETTO_IMAGE=ghcr.io/graffic-applications/parletto-core:v0.1.15 in .env if you pinned
docker compose up -d       # runs the migrations, then starts the server
docker compose logs web    # look for "CreateChannelCanvases: migrated" and "AddSharedFilesIndexToActiveStorageAttachments: migrated", then "Server started"
docker compose exec web bin/rails parletto:doctor
```

If you build from source, replace `docker compose pull` with:

```bash
git fetch --tags
git checkout v0.1.15
PARLETTO_REVISION=$(git rev-parse --short HEAD) docker compose build
```

- **Android apps you build yourself:** the Android shell changed (`AndroidManifest.xml` asks for the microphone, `RECORD_AUDIO`, so the composer's mic button can record voice clips), so build and install the app again to get it (see [mobile/README.md](mobile/README.md)). Until then, tapping the mic in the app says microphone access is blocked; the web app and the iOS app record without a new build.
- **Voice clips need no new settings:** a clip is uploaded like any other file, with the same 50 MB limit and storage, so a server that takes file uploads takes clips too.

Nothing else changes: no new settings in `.env`, and the iOS app needs no new build.

### v0.1.15 → v0.1.16

It has no migrations and no configuration changes, so the same `docker-compose.yml`, `.env` and volume work, and rolling back to v0.1.15 needs no restore. This also applies to an upgrade to `main` from v0.1.15. Nothing runs a migration, but back up first anyway, as always. With the prebuilt image:

```bash
bin/backup                 # writes backups/<YYYYMMDD-HHMMSS>/
docker compose pull        # or set PARLETTO_IMAGE=ghcr.io/graffic-applications/parletto-core:v0.1.16 in .env if you pinned
docker compose up -d       # no migrations to run; starts the server
docker compose logs web    # look for "Server started"
docker compose exec web bin/rails parletto:doctor
```

If you build from source, replace `docker compose pull` with:

```bash
git fetch --tags
git checkout v0.1.16
PARLETTO_REVISION=$(git rev-parse --short HEAD) docker compose build
```

- **Exports now include channel canvases:** an export made with v0.1.16 carries each channel's canvas and its history, and `parletto:import:parletto` on v0.1.16 brings them in. An export made with v0.1.15 or earlier has no canvases, so an import of it leaves the channels without one, as before. After a rollback, v0.1.15 refuses an export made with v0.1.16, as it does any export from a newer release.

Nothing else changes: the Android and iOS apps need no new build.

### v0.1.16 → v0.1.17

It has no migrations and no configuration changes, so the same `docker-compose.yml`, `.env` and volume work, and rolling back to v0.1.16 needs no restore. This also applies to an upgrade to `main` from v0.1.16. Nothing runs a migration, but back up first anyway, as always. With the prebuilt image:

```bash
bin/backup                 # writes backups/<YYYYMMDD-HHMMSS>/
docker compose pull        # or set PARLETTO_IMAGE=ghcr.io/graffic-applications/parletto-core:v0.1.17 in .env if you pinned
docker compose up -d       # no migrations to run; starts the server
docker compose logs web    # look for "Server started"
docker compose exec web bin/rails parletto:doctor
```

If you build from source, replace `docker compose pull` with:

```bash
git fetch --tags
git checkout v0.1.17
PARLETTO_REVISION=$(git rev-parse --short HEAD) docker compose build
```

- **Android apps you build yourself:** the Android shell changed (`AndroidManifest.xml` adds share intent filters and `NativeShare.java` receives what is shared), so build and install the app again to see Parletto in the Android share sheet (see [mobile/README.md](mobile/README.md)). The old build keeps working without it.
- **Sharing to the installed web app:** the share sheet needs the web app's service worker, which the installed app registers when it opens. After upgrading, open the installed app once (or reinstall it) before sharing to it.

Nothing else changes: no new settings in `.env`, and the iOS app needs no new build.

### v0.1.17 → v0.1.18

This also applies to an upgrade to `main` from v0.1.17. It has 1 new migration, applied on the first boot. It only adds one column, `native_push_devices.actions`, which records whether a phone's Android app draws its own notifications with Reply and Mark as read. Every existing device starts at `false`, and it rewrites no data, so the first boot takes no longer than usual. No configuration changes: the same `docker-compose.yml`, `.env` and volume work. Rolling back to v0.1.17 afterwards needs no restore: v0.1.17 ignores the column, so every phone gets plain notifications again, without the two actions, until you upgrade again.

Because it migrates the database, take a backup before you start it. With the prebuilt image:

```bash
bin/backup                 # writes backups/<YYYYMMDD-HHMMSS>/
docker compose pull        # or set PARLETTO_IMAGE=ghcr.io/graffic-applications/parletto-core:v0.1.18 in .env if you pinned
docker compose up -d       # runs the migration, then starts the server
docker compose logs web    # look for "AddActionsToNativePushDevices: migrated", then "Server started"
docker compose exec web bin/rails parletto:doctor
```

If you build from source, replace `docker compose pull` with:

```bash
git fetch --tags
git checkout v0.1.18
PARLETTO_REVISION=$(git rev-parse --short HEAD) docker compose build
```

- **Android apps you build yourself:** Reply and Mark as read on message notifications need a new build of the Android app (the shell adds `NotificationActions.java`, `NotificationActionReceiver.java` and `ParlettoMessagingService.java`; see [mobile/README.md](mobile/README.md)). An older build keeps the plain notifications it had: it doesn't tell the server it can show the actions, so the server keeps sending it the same notifications as before.

Nothing else changes: no new settings in `.env`, and the iOS app needs no new build.

### v0.1.18 → v0.1.19

It has no migrations and no configuration changes, so the first boot takes no longer than usual, the same `docker-compose.yml`, `.env` and volume work, and rolling back to v0.1.18 needs no restore. This also applies to an upgrade to `main` from v0.1.18. Nothing runs a migration, but back up first anyway, as always. With the prebuilt image:

```bash
bin/backup                 # writes backups/<YYYYMMDD-HHMMSS>/
docker compose pull        # or set PARLETTO_IMAGE=ghcr.io/graffic-applications/parletto-core:v0.1.19 in .env if you pinned
docker compose up -d       # no migrations to run; starts the server
docker compose logs web    # look for "Server started"
docker compose exec web bin/rails parletto:doctor
```

If you build from source, replace `docker compose pull` with:

```bash
git fetch --tags
git checkout v0.1.19
PARLETTO_REVISION=$(git rev-parse --short HEAD) docker compose build
```

- **Security updates:** the `rubyzip` gem moves to 3.9.0 ([GHSA-fmhr-2h97-2qjq](https://github.com/advisories/GHSA-fmhr-2h97-2qjq): reading a zip entry ignored `validate_entry_sizes`, so an entry's declared size did not bound memory). The Slack import was not exposed, since it counts the bytes it reads against its own limit, but the gem is updated anyway. The `action_text-trix` gem moves to 2.1.21 and `crass`, used by the HTML sanitizer, to 1.0.10, for the advisories listed in [CHANGELOG.md](CHANGELOG.md#0119---2026-12-22). These are reasons to upgrade soon.
- **Policy hooks for limits:** `Rails.configuration.x.membership_policy`, `Rails.configuration.x.upload_policy` and `Organization#stored_bytes` let a server limit seats, organizations or uploads (see [docs/self-hosting.md](docs/self-hosting.md#limit-seats-organizations-and-uploads)). By default everything is allowed, as before, so there is nothing to configure.
- **Mark as read in browser notifications:** Web Push notifications for messages in the browser and the installed web app gain a Mark as read action. No new build of any app is needed; a notification already showing before the upgrade has no action.

Nothing else changes: no new settings in `.env`, and the Android and iOS apps need no new build.

### v0.1.19 → v0.1.20

It has no migrations and no configuration changes, so the first boot takes no longer than usual, the same `docker-compose.yml`, `.env` and volume work, and rolling back to v0.1.19 needs no restore. This also applies to an upgrade to `main` from v0.1.19. Nothing runs a migration, but back up first anyway, as always. With the prebuilt image:

```bash
bin/backup                 # writes backups/<YYYYMMDD-HHMMSS>/
docker compose pull        # or set PARLETTO_IMAGE=ghcr.io/graffic-applications/parletto-core:v0.1.20 in .env if you pinned
docker compose up -d       # no migrations to run; starts the server
docker compose logs web    # look for "Server started"
docker compose exec web bin/rails parletto:doctor
```

If you build from source, replace `docker compose pull` with:

```bash
git fetch --tags
git checkout v0.1.20
PARLETTO_REVISION=$(git rev-parse --short HEAD) docker compose build
```

- **No more double posts:** a message sent from a phone with the send button could come back into the composer, so a second tap posted it twice. This is the reason to upgrade now.
- **Update toast:** after you redeploy, the browser, the installed web app and the iOS and Android apps show "Parletto was updated" with a Reload button. The page never reloads by itself, and an unsent draft stays.
- **Update notice for server admins:** organization settings show server admins a "Parletto X is available" banner when a newer release is out. The server asks GitHub's latest release at most once a day, in a background job (`UpdateCheckJob`). `PARLETTO_UPDATE_CHECK=0` turns the check off (the doctor's too); `config.x.update_notice = false` turns off only the notice. See [docs/self-hosting.md](docs/self-hosting.md#update-notice).
- **Security updates:** the `bootsnap` gem ([GHSA-g89x-j74c-fw84](https://github.com/advisories/GHSA-g89x-j74c-fw84)) and the `rdoc` gem ([GHSA-r7hm-9qmr-qfh4](https://github.com/advisories/GHSA-r7hm-9qmr-qfh4)) are updated.
- **Android App Links:** message, channel and thread links (and the organization's other pages) open in the Android app, but only with a new build of the Android app (the shell changes `AndroidManifest.xml` and `MainActivity.java`; see [mobile/README.md](mobile/README.md)). Until then they open in the browser, as before. The iOS app needs no new build: the server serves the paths in `apple-app-site-association`.
- **Links in organization settings:** `Rails.configuration.x.organization_settings_links` lets a server add links to its own pages in the organization settings sidebar (see [docs/self-hosting.md](docs/self-hosting.md#add-links-to-organization-settings)). There are none by default, so the sidebar is unchanged.

Nothing else changes: no new settings in `.env`. The Android app needs a new build for its links (PCORE-718); the iOS app does not.

### v0.1.20 → v0.1.21

This also applies to an upgrade to `main` from v0.1.20. It has 2 new migrations, applied on the first boot. Each only adds one column to `users`, with no backfill: `db/migrate/20261225120000_add_recent_emoji_to_users.rb` adds `users.recent_emoji` (your most recent emoji for quick reactions; `NOT NULL` with a default of `[]`, so everyone starts with none) and `db/migrate/20261225130000_add_time_format_to_users.rb` adds `users.time_format` (nullable; null is Auto). They rewrite no data and run in well under a second on a normal database, so the first boot takes no longer than usual. No configuration changes: the same `docker-compose.yml`, `.env` and volume work. Rolling back to v0.1.20 afterwards needs no restore: v0.1.20 ignores the two extra columns, so quick reactions go back to the fixed 👍 ❤️ 😂 and times to v0.1.20's 12-hour format, until you upgrade again.

Because it migrates the database, take a backup with `bin/backup` before you start it, as always. With the prebuilt image:

```bash
bin/backup                 # writes backups/<YYYYMMDD-HHMMSS>/
docker compose pull        # or set PARLETTO_IMAGE=ghcr.io/graffic-applications/parletto-core:v0.1.21 in .env if you pinned
docker compose up -d       # runs the 2 migrations, then starts the server
docker compose logs web    # look for "AddRecentEmojiToUsers: migrated" and "AddTimeFormatToUsers: migrated", then "Server started"
docker compose exec web bin/rails parletto:doctor
```

If you build from source, replace `docker compose pull` with:

```bash
git fetch --tags
git checkout v0.1.21
PARLETTO_REVISION=$(git rev-parse --short HEAD) docker compose build
```

- **Search in a conversation on a phone:** channel, DM and thread headers have a Search button that opens search full-screen, already filled in with `in:#<channel> ` or `in:@<person> `. Desktop is unchanged.
- **Reactions on a phone:** a long press on a reaction shows who reacted, with their photos (from the new `GET /api/v1/channels/:channel_id/messages/:id/reactions`). Quick reactions on the phone sheet and the desktop hover bar are your most recent emoji, kept in `users.recent_emoji` so every device shows the same ones.
- **Image viewer:** swipe, the arrow keys or the chevrons move between a message's images, with pinch and double-tap zoom and an "n of m" counter.
- **Channel details:** tapping a channel's or DM's name opens About, Members, Pinned and Files. On a phone the header is now only the name and Search. For API clients, the channel JSON (`GET /api/v1/channels/:id`) gains `member_count`; it is additive, and nothing was removed.
- **Inline formatting:** `*bold*`, `_italic_`, `~strike~` and `` `code` `` turn into formatted text as you type, in every composer.
- **Time format:** Settings → Appearance has Auto (follows the device's language and region, the default), 12-hour or 24-hour for every time in the app, kept in `users.time_format`. With Auto, devices set to a 24-hour region now show 24-hour times without anyone changing anything.

Nothing else changes: no new settings in `.env`, and neither the Android nor the iOS app needs a new build.

### v0.1.21 → v0.1.22

This also applies to an upgrade to `main` from v0.1.21. It has 1 new migration, applied on the first boot. `db/migrate/20261225140000_add_self_dm_user_to_channels.rb` adds a nullable `channels.self_dm_user_id` column (the person a DM with yourself belongs to) and a unique index on (`organization_id`, `self_dm_user_id`) for the rows that have one. There is no backfill: every existing channel and DM keeps a null, so it rewrites no data and runs in well under a second on a normal database, and the first boot takes no longer than usual. No configuration changes: the same `docker-compose.yml`, `.env` and volume work. Rolling back to v0.1.21 afterwards needs no restore: v0.1.21 ignores the extra column, and a DM with yourself made in v0.1.22 stays in the DM list as a one-member DM with no name, with its messages, until you upgrade again.

Because it migrates the database, take a backup with `bin/backup` before you start it, as always. With the prebuilt image:

```bash
bin/backup                 # writes backups/<YYYYMMDD-HHMMSS>/
docker compose pull        # or set PARLETTO_IMAGE=ghcr.io/graffic-applications/parletto-core:v0.1.22 in .env if you pinned
docker compose up -d       # runs the migration, then starts the server
docker compose logs web    # look for "AddSelfDmUserToChannels: migrated", then "Server started"
docker compose exec web bin/rails parletto:doctor
```

If you build from source, replace `docker compose pull` with:

```bash
git fetch --tags
git checkout v0.1.22
PARLETTO_REVISION=$(git rev-parse --short HEAD) docker compose build
```

- **Message yourself:** a DM with just you, for notes, links and photos. The New DM picker lists you first. (Since v0.1.27 there is no "Message yourself" entry in the phone's organization menu or beside the settings gear on a computer; use the New DM picker.) It is never unread and never notifies. For API clients, DM JSON gains `self_dm`; it is additive, and nothing was removed.
- **Away from the user menu:** "Set yourself as away" / "Set yourself as active" in the menu behind your avatar at the bottom of the left rail on a computer, and on a phone in the "You" sheet behind your avatar in the top bar (in the organization menu before v0.1.27). It is the same setting as `/away`, `/active` and "Show when I'm online".
- **Icon badge for the installed web app:** an app installed from Chrome or Edge shows your unread total on its icon. Web Push payloads gain `badge` with that total; it is additive, and a push without it leaves the badge alone.
- **Pull to refresh on a phone:** the channel list, Notifications, Threads and the home dashboard refetch in place when pulled down from the top.
- **Faster channel load:** opening a channel shows its header and composer at once, and only the messages pane loads. The DM list (`GET /api/v1/channels/direct_messages`) gains each DM's `members` and `system_dm`, also additive.
- **Tidier header:** star and pinned messages moved into the channel's ⋮ menu, and a short channel name on a computer shows in full instead of being cut off.

Nothing else changes: no new settings in `.env`, and neither the Android nor the iOS app needs a new build.

### v0.1.22 → v0.1.23

It has no migrations and no configuration changes, so the first boot takes no longer than usual, the same `docker-compose.yml`, `.env` and volume work, and rolling back to v0.1.22 needs no restore: v0.1.22 has the same schema, and DMs, group DMs and self-DMs brought over by the Slack import are ordinary DMs that it lists and opens. This also applies to an upgrade to `main` from v0.1.22. Nothing runs a migration, but back up first anyway, as always. With the prebuilt image:

```bash
bin/backup                 # writes backups/<YYYYMMDD-HHMMSS>/
docker compose pull        # or set PARLETTO_IMAGE=ghcr.io/graffic-applications/parletto-core:v0.1.23 in .env if you pinned
docker compose up -d       # no migrations to run; starts the server
docker compose logs web    # look for "Server started"
docker compose exec web bin/rails parletto:doctor
```

If you build from source, replace `docker compose pull` with:

```bash
git fetch --tags
git checkout v0.1.23
PARLETTO_REVISION=$(git rev-parse --short HEAD) docker compose build
```

- **API change: `messages` on `GET /api/v1/channels/:id` is now opt-in.** The response no longer includes the channel's latest page of `messages` unless you ask for it with `?include=messages`. `channel` and `last_read_at` are unchanged. The web app never read `messages` there (it loads history from `GET /api/v1/channels/:id/messages`), and a bot's response never had it. A script or API client that reads `messages` from this endpoint must add the parameter:

  ```
  # Before (v0.1.22): the response is { channel, messages, last_read_at }
  GET /api/v1/channels/42

  # After (v0.1.23): the same request gives { channel, last_read_at } only;
  # ask for the same page of messages as before with
  GET /api/v1/channels/42?include=messages
  ```

  Without the parameter the `messages` key is absent, not an empty list.
- **Slack import brings DMs and group DMs:** `bin/rails "parletto:import:slack[ORG_SLUG,/path/to/export.zip]"` now also imports `dms.json` and `mpims.json` when the export has them. A DM goes onto the DM its people already have (or a new one), a DM someone had with themselves onto their own self-DM, and a group DM becomes a group DM. Nobody is notified and the DMs are marked read; running it again adds nothing twice. The summary gains `DMs and group DMs: N created, N already there`. See [docs/slack-import.md](docs/slack-import.md).
- **Reduce motion:** Parletto follows the device's reduce-motion setting, and Settings → Appearance has a Motion choice ("Match device", the default, or "Reduce motion"). Pages, panels, sheets, the image viewer and toasts then appear in place instead of sliding. The choice is kept on each device, not on the account.
- **Push delivery log line:** `WebPushJob` logs one info line per message with the ids of the native devices and browser subscriptions delivered to, failed (with the HTTP status) and removed as gone, and the recipients skipped as active. It has ids only, never content, tokens, endpoints or emails.

Nothing else changes: no new settings in `.env`, and neither the Android nor the iOS app needs a new build.

### v0.1.23 → v0.1.24

It has no migrations and no configuration changes, so the first boot takes no longer than usual, the same `docker-compose.yml`, `.env` and volume work, and rolling back to v0.1.23 needs no restore: v0.1.23 has the same schema, and private channels brought over by the Slack import are ordinary private channels that it lists and opens for their members. This also applies to an upgrade to `main` from v0.1.23. Nothing runs a migration, but back up first anyway, as always. With the prebuilt image:

```bash
bin/backup                 # writes backups/<YYYYMMDD-HHMMSS>/
docker compose pull        # or set PARLETTO_IMAGE=ghcr.io/graffic-applications/parletto-core:v0.1.24 in .env if you pinned
docker compose up -d       # no migrations to run; starts the server
docker compose logs web    # look for "Server started"
docker compose exec web bin/rails parletto:doctor
```

If you build from source, replace `docker compose pull` with:

```bash
git fetch --tags
git checkout v0.1.24
PARLETTO_REVISION=$(git rev-parse --short HEAD) docker compose build
```

- **Slack import brings private channels:** `bin/rails "parletto:import:slack[ORG_SLUG,/path/to/export.zip]"` now also imports `groups.json` when the export has it. Each private channel stays private, with only its Slack members who became organization members; one whose name a public channel already has is created as `name-private`. Nobody is notified and it is marked read; running it again adds nothing twice. The summary gains `Private channels: N created, N already imported, N matched to an existing private channel by name`. See [docs/slack-import.md](docs/slack-import.md).
- **Phone polish:** the keyboard stays up after Send, "Reply in thread" opens the thread ready to type, the long-press sheet shows which message it is for, and a thread's header shows its channel.
- **Reply from the Threads page:** each thread has a "Reply…" field that replies in place. The threads API gains `replies_open` on each thread; it is additive.
- **Policy refusals inline:** a host's upload or membership policy refusal stays on screen next to what was refused, instead of in a toast.
- **Pull to refresh** follows "Reduce motion" in Settings → Appearance too.

Nothing else changes: no new settings in `.env`, and neither the Android nor the iOS app needs a new build.

### v0.1.24 → v0.1.25

It has no migrations and no configuration changes, so the first boot takes no longer than usual, the same `docker-compose.yml`, `.env` and volume work, and rolling back to v0.1.24 needs no restore: v0.1.24 has the same schema, and the pins, custom emoji reactions and archive dates the Slack import now brings over are ordinary pins, reactions and archived channels that it shows as usual. This also applies to an upgrade to `main` from v0.1.24. Nothing runs a migration, but back up first anyway, as always. With the prebuilt image:

```bash
bin/backup                 # writes backups/<YYYYMMDD-HHMMSS>/
docker compose pull        # or set PARLETTO_IMAGE=ghcr.io/graffic-applications/parletto-core:v0.1.25 in .env if you pinned
docker compose up -d       # no migrations to run; starts the server
docker compose logs web    # look for "Server started"
docker compose exec web bin/rails parletto:doctor
```

If you build from source, replace `docker compose pull` with:

```bash
git fetch --tags
git checkout v0.1.25
PARLETTO_REVISION=$(git rev-parse --short HEAD) docker compose build
```

- **Slack import:** pins come over (pinned quietly, by the author when a member, otherwise by the "Slack import" account), reactions with a name matching one of the organization's custom emoji come over as that emoji (add them before importing; the import creates none), and channels archived in Slack are archived as of their last message. The summary gains a `Pins: N` line. See [docs/slack-import.md](docs/slack-import.md).
- **Phone polish:** the channel header shows the member count and the topic, tapping your avatar opens a "You" sheet, and the search filters can be tapped to type them.
- **iOS edge-swipe back** needs a rebuilt iOS app; the web app and the Android app need nothing.

Nothing else changes: no new settings in `.env`, and the Android app needs no new build.

### v0.1.25 → v0.1.26

It has no migrations and no configuration changes, so the first boot takes no longer than usual, the same `docker-compose.yml`, `.env` and volume work, and rolling back to v0.1.25 needs no restore: v0.1.25 has the same schema, and this release stores nothing new (the `photo_url` in the channel member lists is read from the existing profile photos). This also applies to an upgrade to `main` from v0.1.25. Nothing runs a migration, but back up first anyway, as always. With the prebuilt image:

```bash
bin/backup                 # writes backups/<YYYYMMDD-HHMMSS>/
docker compose pull        # or set PARLETTO_IMAGE=ghcr.io/graffic-applications/parletto-core:v0.1.26 in .env if you pinned
docker compose up -d       # no migrations to run; starts the server
docker compose logs web    # look for "Server started"
docker compose exec web bin/rails parletto:doctor
```

If you build from source, replace `docker compose pull` with:

```bash
git fetch --tags
git checkout v0.1.26
PARLETTO_REVISION=$(git rev-parse --short HEAD) docker compose build
```

- **Phone polish:** link previews fit the message column, the top-bar bell opens Activity, the image viewer is full-bleed black with a Share button (Save to Photos on iOS), you edit your message in the composer, and tapping an avatar or a name opens a profile sheet.
- **@-mention list:** people first with their photos, @channel and @here last and never preselected, on a phone and on a computer.
- **API:** `/api/v1/channels/:id/members` and `/api/v1/channels/dm_members` gain a `photo_url` field per person (or null). It is additive; nothing is removed or renamed.

Nothing else changes: no new settings in `.env`, and neither the Android nor the iOS app needs a new build.

### v0.1.26 → v0.1.27

It has no migrations and no configuration changes, so the first boot takes no longer than usual, and the same `docker-compose.yml`, `.env` and volume work. This also applies to an upgrade to `main` from v0.1.26. Nothing runs a migration, but back up first anyway, as always. With the prebuilt image:

```bash
bin/backup                 # writes backups/<YYYYMMDD-HHMMSS>/
docker compose pull        # or set PARLETTO_IMAGE=ghcr.io/graffic-applications/parletto-core:v0.1.27 in .env if you pinned
docker compose up -d       # no migrations to run; starts the server
docker compose logs web    # look for "Server started"
docker compose exec web bin/rails parletto:doctor
```

If you build from source, replace `docker compose pull` with:

```bash
git fetch --tags
git checkout v0.1.27
PARLETTO_REVISION=$(git rev-parse --short HEAD) docker compose build
```

- **Slack parity:** threads show an "N replies" line under the parent, search results show photos, highlighted words and file chips, and channel notifications are one row (All messages, Only mentions, or the new Nothing) plus a separate Mute switch.
- **"Message yourself" and Away moved:** the "Message yourself" button beside the settings gear in the desktop rail, and the phone organization menu's "Message yourself" and "Set yourself as away/active", are gone. Your DM with yourself is first in the New DM picker, and Away is in your own menu (the avatar menu at the bottom of the rail on a computer, the "You" sheet on a phone). `/away` and `/active` still work.
- **Links:** every web address in a message is a link now, in messages already sent too, and links to this server open in the app.
- **API:** the message APIs return the linked HTML in `content`: a bare `https://…` in the text comes back wrapped in an `<a href>`. The stored message is unchanged, so an integration that posts or edits messages is unaffected, but one that compares `content` with what it sent, or parses it, sees the added links. `PATCH /api/v1/channels/:id/notification_level` also accepts `level: "nothing"`, the thread API adds `older_reply_count`, and search results add `user.photo_url` and `files` and the response adds `text`. Nothing is removed or renamed.
- **Slack import:** `SLACK_IMPORT_FILES=1` copies the files uploaded to Slack into their messages (with `SLACK_TOKEN` when the export's links need one). It is opt-in; without it the import is unchanged. See [docs/slack-import.md](docs/slack-import.md#copying-files).

Rolling back to v0.1.26 needs no restore, with one step first. v0.1.26 has the same schema, but it doesn't know the new "Nothing" notification level, and for a member who chose it, opening that channel or changing its sidebar place fails until the level is one v0.1.26 knows. Before you roll back, while v0.1.27 still runs, set those channels to Only mentions, the nearest level v0.1.26 has:

```bash
docker compose exec web bin/rails runner 'ChannelMembership.where(notification_level: "nothing").update_all(notification_level: "mentions")'
```

Files the Slack import copied stay as ordinary uploads on v0.1.26.

Nothing else changes: no new settings in `.env`, and neither the Android nor the iOS app needs a new build.

### v0.1.27 → v0.1.28

It has no migrations and no configuration changes, so the first boot takes no longer than usual, and the same `docker-compose.yml`, `.env` and volume work. This also applies to an upgrade to `main` from v0.1.27. Nothing runs a migration, but back up first anyway, as always. With the prebuilt image:

```bash
bin/backup                 # writes backups/<YYYYMMDD-HHMMSS>/
docker compose pull        # or set PARLETTO_IMAGE=ghcr.io/graffic-applications/parletto-core:v0.1.28 in .env if you pinned
docker compose up -d       # no migrations to run; starts the server
docker compose logs web    # look for "Server started"
docker compose exec web bin/rails parletto:doctor
```

If you build from source, replace `docker compose pull` with:

```bash
git fetch --tags
git checkout v0.1.28
PARLETTO_REVISION=$(git rev-parse --short HEAD) docker compose build
```

- **Files in place:** in Files, videos and audio play full screen in the app, and on a phone other files open the share sheet (or download in the same tab) instead of a browser tab, which in the Android and iOS apps couldn't read the file. A long press on a file on a phone offers Share, Open message and Copy link.
- **Channel header on a computer:** the ⋯ ("Channel actions") menu is gone and the Messages / Canvas tabs sit in its place. Everything it had, and "Search in this channel", is in the channel details you open from the channel's name.
- **Phone:** the channel header no longer shows the member count, and on About Me and Organization Details "Save Changes" stays on screen and is disabled until something changes.
- **Android app:** every Copy button works.
- **API:** the files API (`/api/v1/files`) adds `download_url` to each file. Nothing is removed or renamed.

Rolling back to v0.1.27 needs no restore: v0.1.27 has the same schema and stores nothing it doesn't know.

Nothing else changes: no new settings in `.env`, and neither the Android nor the iOS app needs a new build.

### v0.1.28 → v0.1.29

It has no migrations and no configuration changes, so the first boot takes no longer than usual, and the same `docker-compose.yml`, `.env` and volume work. This also applies to an upgrade to `main` from v0.1.28. Nothing runs a migration, but back up first anyway, as always. With the prebuilt image:

```bash
bin/backup                 # writes backups/<YYYYMMDD-HHMMSS>/
docker compose pull        # or set PARLETTO_IMAGE=ghcr.io/graffic-applications/parletto-core:v0.1.29 in .env if you pinned
docker compose up -d       # no migrations to run; starts the server
docker compose logs web    # look for "Server started"
docker compose exec web bin/rails parletto:doctor
```

If you build from source, replace `docker compose pull` with:

```bash
git fetch --tags
git checkout v0.1.29
PARLETTO_REVISION=$(git rev-parse --short HEAD) docker compose build
```

- **Sidebar:** on a phone, a long press on a channel or DM opens a sheet of its actions. The Activity section collapses from its header, on a computer too, and stays as you left it on that device (kept in the browser, not on the server).
- **Phone browsers:** the on-screen keyboard no longer covers the channel or thread composer.
- **Phone layout:** reloading the Activity page (`/<organization>/activity`, a new page address the app already linked to) no longer shows "page not found", iOS no longer zooms into text fields, long names end in "…" on one line, and small controls take a 44px tap.
- **API:** unchanged.

Rolling back to v0.1.28 needs no restore: v0.1.28 has the same schema and stores nothing it doesn't know.

Nothing else changes: no new settings in `.env`, and neither the Android nor the iOS app needs a new build.

### v0.1.29 → v0.1.30

It has no migrations and no configuration changes, so the first boot takes no longer than usual, and the same `docker-compose.yml`, `.env` and volume work. This also applies to an upgrade to `main` from v0.1.29. Nothing runs a migration, but back up first anyway, as always. With the prebuilt image:

```bash
bin/backup                 # writes backups/<YYYYMMDD-HHMMSS>/
docker compose pull        # or set PARLETTO_IMAGE=ghcr.io/graffic-applications/parletto-core:v0.1.30 in .env if you pinned
docker compose up -d       # no migrations to run; starts the server
docker compose logs web    # look for "Server started"
docker compose exec web bin/rails parletto:doctor
```

If you build from source, replace `docker compose pull` with:

```bash
git fetch --tags
git checkout v0.1.30
PARLETTO_REVISION=$(git rev-parse --short HEAD) docker compose build
```

- **Phone layout:** the group and Add People dialogs fill the screen, Send later and Scheduled messages fit a 360px screen, the Activity, People and Files headers are shorter, and more buttons in settings and dialogs take a 44px tap. The computer layout is unchanged.
- **API:** unchanged.

Rolling back to v0.1.29 needs no restore: v0.1.29 has the same schema and stores nothing it doesn't know.

Nothing else changes: no new settings in `.env`, and neither the Android nor the iOS app needs a new build.

### v0.1.30 → v0.1.31

This also applies to an upgrade to `main` from v0.1.30. It has 1 new migration, applied on the first boot. `db/migrate/20261226120000_add_thread_root_to_scheduled_messages.rb` adds two columns to `scheduled_messages` for Send later in threads: a nullable, indexed `thread_root_id` (foreign key to `messages`, so deleting a thread's first message for good also deletes its scheduled replies) and an `also_in_channel` boolean (default false, not null). There is no backfill: every message already scheduled keeps a null `thread_root_id`, stays pending and still posts in its channel at its time, so it rewrites no data and the first boot takes no longer than usual. No configuration changes: the same `docker-compose.yml`, `.env` and volume work.

Because it migrates the database, take a backup with `bin/backup` before you start it, as always. With the prebuilt image:

```bash
bin/backup                 # writes backups/<YYYYMMDD-HHMMSS>/
docker compose pull        # or set PARLETTO_IMAGE=ghcr.io/graffic-applications/parletto-core:v0.1.31 in .env if you pinned
docker compose up -d       # runs the migration, then starts the server
docker compose logs web    # look for "AddThreadRootToScheduledMessages: migrated", then "Server started"
docker compose exec web bin/rails parletto:doctor
```

If you build from source, replace `docker compose pull` with:

```bash
git fetch --tags
git checkout v0.1.31
PARLETTO_REVISION=$(git rev-parse --short HEAD) docker compose build
```

- **Send later in threads:** the thread composer has Send later, and a thread lists its own scheduled replies. For API clients, `POST /api/v1/channels/:id/scheduled_messages` accepts `thread_root_id` and `also_in_channel`, `GET` on the same path accepts `?thread_root_id=`, and scheduled message JSON gains `thread_root_id` and `also_in_channel`. All of it is additive.
- **Scheduled tab on the Drafts page:** it lists every message you scheduled in the organization. It reads the new `GET /api/v1/scheduled_messages` (your own pending ones in the current organization), which bots can call too. It is a new endpoint; nothing was removed or changed.
- **Phone layout:** Forward message, Create a poll, Members, Add a bookmark, Send feedback and Report fill the screen on a phone. The computer layout is unchanged.

Rolling back to v0.1.30 afterwards needs no restore: v0.1.30 ignores the two columns. But v0.1.30 doesn't know about thread replies, so it would post a scheduled reply that is still pending in the channel as an ordinary message when its time comes. Before rolling back, send or cancel pending scheduled thread replies (Drafts → Scheduled, "in thread").

Nothing else changes: no new settings in `.env`, and neither the Android nor the iOS app needs a new build.

### v0.1.31 → v0.1.32

This also applies to an upgrade to `main` from v0.1.31. It has 1 new migration, applied on the first boot. `db/migrate/20261226130000_add_completed_at_to_saved_messages.rb` adds a nullable `completed_at` column to `saved_messages`, set when you mark a saved message complete. There is no backfill: every message already saved keeps a null `completed_at` and stays In progress, so it rewrites no data and the first boot takes no longer than usual. No configuration changes: the same `docker-compose.yml`, `.env` and volume work.

Because it migrates the database, take a backup with `bin/backup` before you start it, as always. With the prebuilt image:

```bash
bin/backup                 # writes backups/<YYYYMMDD-HHMMSS>/
docker compose pull        # or set PARLETTO_IMAGE=ghcr.io/graffic-applications/parletto-core:v0.1.32 in .env if you pinned
docker compose up -d       # runs the migration, then starts the server
docker compose logs web    # look for "AddCompletedAtToSavedMessages: migrated", then "Server started"
docker compose exec web bin/rails parletto:doctor
```

If you build from source, replace `docker compose pull` with:

```bash
git fetch --tags
git checkout v0.1.32
PARLETTO_REVISION=$(git rev-parse --short HEAD) docker compose build
```

- **Saved: In progress and Completed:** a saved message can be marked complete. For API clients, every saved entry gains `completed_at` (null while in progress), `GET /api/v1/saved_messages` gains `completed_message_ids` and an optional `?status=in_progress|completed` (without it, it lists every save as before), and the new `PATCH /api/v1/messages/:message_id/save` with `{ "completed": true|false }` sets or clears it. All of it is additive.
- **Sent tab on the Drafts page:** it lists your own messages in the organization. It reads the new `GET /api/v1/messages/sent`, which bots can call for their own messages. It is a new endpoint; nothing was removed or changed.
- **Saved: Remind me, sidebar Unreads only filter and DM sort:** these use the existing APIs or are kept in the browser, with no API change.

Rolling back to v0.1.31 afterwards needs no restore: v0.1.31 ignores the column. It doesn't know about Completed, so saved messages you marked complete show in its Saved list again; mark them complete again after you upgrade back, or unsave them.

Nothing else changes: no new settings in `.env`, and neither the Android nor the iOS app needs a new build.

### v0.1.32 → v0.1.33

This also applies to an upgrade to `main` from v0.1.32. It has 1 new migration, applied on the first boot. `db/migrate/20261227120000_add_join_leave_messages_enabled_to_channels.rb` adds a `join_leave_messages_enabled` column to `channels` (boolean, default true, not null), which the channel details' "Show when people join or leave" switch turns off. Every existing channel gets the default, true, so join and leave lines keep being posted until someone turns them off. It adds a column with a default and does no backfill, so the first boot takes no longer than usual. No configuration changes: the same `docker-compose.yml`, `.env` and volume work.

Because it migrates the database, take a backup with `bin/backup` before you start it, as always. With the prebuilt image:

```bash
bin/backup                 # writes backups/<YYYYMMDD-HHMMSS>/
docker compose pull        # or set PARLETTO_IMAGE=ghcr.io/graffic-applications/parletto-core:v0.1.33 in .env if you pinned
docker compose up -d       # runs the migration, then starts the server
docker compose logs web    # look for "AddJoinLeaveMessagesEnabledToChannels: migrated", then "Server started"
docker compose exec web bin/rails parletto:doctor
```

If you build from source, replace `docker compose pull` with:

```bash
git fetch --tags
git checkout v0.1.33
PARLETTO_REVISION=$(git rev-parse --short HEAD) docker compose build
```

The API changes are all additive; nothing was removed or changed:

- **Show when people join or leave:** channels in the API gain `join_leave_messages_enabled` (and `can_set_join_leave_messages`), `PATCH /api/v1/channels/:id` accepts `join_leave_messages_enabled` from organization owners and the channel's creator (anyone else, bots included, gets a `403`), and the `channel_updated` broadcast carries it. Organization exports include it, and importing an older export leaves it on.
- **Jump to date:** `GET /api/v1/channels/:id/messages` takes an optional `?around_date=<ISO 8601 time>` and returns the page around the first message at or after that time. Without it, nothing changes.
- **Search `has:file` and `has:image`:** `GET /api/v1/messages/search` understands both in `q`, and its `filters` gains `has_file` and `has_image` (false when they aren't used).
- **Phone: edit the topic from the channel header:** uses the existing API.

Rolling back to v0.1.32 afterwards needs no restore: v0.1.32 ignores the column. It doesn't know about the switch, so channels where you turned join and leave lines off post them again until you upgrade back.

Nothing else changes: no new settings in `.env`, and neither the Android nor the iOS app needs a new build.

### v0.1.33 → v0.1.34

This also applies to an upgrade to `main` from v0.1.33. It has 1 new migration, applied on the first boot. `db/migrate/20261227130000_add_closed_at_to_channel_memberships.rb` adds a nullable `closed_at` column to `channel_memberships`, which "Close conversation" on a DM sets. Every existing membership gets null, which means open, so every DM and group DM stays in the sidebar. It adds a nullable column and does no backfill, so the first boot takes no longer than usual. No configuration changes: the same `docker-compose.yml`, `.env` and volume work.

Because it migrates the database, take a backup with `bin/backup` before you start it, as always. With the prebuilt image:

```bash
bin/backup                 # writes backups/<YYYYMMDD-HHMMSS>/
docker compose pull        # or set PARLETTO_IMAGE=ghcr.io/graffic-applications/parletto-core:v0.1.34 in .env if you pinned
docker compose up -d       # runs the migration, then starts the server
docker compose logs web    # look for "AddClosedAtToChannelMemberships: migrated", then "Server started"
docker compose exec web bin/rails parletto:doctor
```

If you build from source, replace `docker compose pull` with:

```bash
git fetch --tags
git checkout v0.1.34
PARLETTO_REVISION=$(git rev-parse --short HEAD) docker compose build
```

The API changes are all additive; nothing was removed or changed:

- **Close conversation:** the new `POST /api/v1/channels/:id/close` closes a DM or group DM for the current user (a `422` on a channel, a `404` on a DM you aren't in; not for bots). `GET /api/v1/channels/direct_messages` keeps its shape and leaves closed DMs out. Opening a DM (`POST /api/v1/channels/:id/visit`) reopens it, and a new `conversation_closed` push tells the user's other tabs. The personal data export gains `closed_at` per channel.
- **Change to a private channel:** `PATCH /api/v1/channels/:id` accepts `private: true` from organization owners (anyone else, bots included, gets a `403`; General, default, archived, DM or already-private channels and `private: false` get a `422`). The channel page's JSON gains `can_make_private`, and the new system line's kind is `system_private`.
- **Search `on:`, `during:`, `is:thread`, `has:pin` and `has:reaction`:** `GET /api/v1/messages/search` understands them in `q`, and its `filters` gains `on` and `during` (null when they aren't used) and `is_thread`, `has_pin` and `has_reaction` (false when they aren't used).
- **Confirm before leaving a private channel, and leaving a quote in the composer:** no API change.

Rolling back to v0.1.33 afterwards needs no restore: v0.1.33 ignores the column. It doesn't know about closing a conversation, so DMs you closed show in its sidebar again; close them again after you upgrade back. Channels made private stay private.

Nothing else changes: no new settings in `.env`, and neither the Android nor the iOS app needs a new build.

### v0.1.34 → v0.1.35

It has no migrations and no configuration changes, so the first boot takes no longer than usual, and the same `docker-compose.yml`, `.env` and volume work. This also applies to an upgrade to `main` from v0.1.34. Nothing runs a migration, but back up first anyway, as always. With the prebuilt image:

```bash
bin/backup                 # writes backups/<YYYYMMDD-HHMMSS>/
docker compose pull        # or set PARLETTO_IMAGE=ghcr.io/graffic-applications/parletto-core:v0.1.35 in .env if you pinned
docker compose up -d       # no migrations to run; starts the server
docker compose logs web    # look for "Server started"
docker compose exec web bin/rails parletto:doctor
```

If you build from source, replace `docker compose pull` with:

```bash
git fetch --tags
git checkout v0.1.35
PARLETTO_REVISION=$(git rev-parse --short HEAD) docker compose build
```

The API changes are all additive; nothing was removed or changed:

- **Bots create channels:** a bot token can now call `POST /api/v1/channels` (it was a `403`), public or private, with `member_ids` to add people in the same call. The bot is the creator and a member, and the audit log records `channel_created` with the bot as the actor. Starting DMs is still a `403` for bots. See [docs/bots-api.md](docs/bots-api.md#create-a-channel).
- **Bots read and save a Canvas:** `GET` and `PUT /api/v1/channels/:channel_id/canvas` and `GET …/canvas/revisions` (and `…/revisions/:revision_id`) now accept a bot token, in a channel or DM the bot is in. A save sends the `version` it started from and gets a `409` if it is stale. See [docs/bots-api.md](docs/bots-api.md#canvas).
- **Convert a group DM to a private channel:** the new `POST /api/v1/channels/:id/convert_to_channel` with a `name` (people only: guests and bots get a `403`). The channel keeps its `id`, members and history, and its `kind` becomes `private_channel`. The channel page's JSON gains `can_convert_to_channel`, members get a `channel_converted` push, the audit log records `channel_converted`, and the system line's kind is `system_converted`.
- **Muted rows in the sidebar:** the channel lists' JSON (`GET /api/v1/channels` and `GET /api/v1/channels/direct_messages`) gains a top-level `muted`, the current user's own mute state.
- **Swipe to reply on a phone, and no notification for your own message:** no API change.

Rolling back to v0.1.34 afterwards needs no restore: v0.1.34 has the same schema. A group DM converted to a private channel stays a private channel there, and v0.1.34's sidebar lists muted rows in plain A–Z order again.

Nothing else changes: no new settings in `.env`, and neither the Android nor the iOS app needs a new build.

### v0.1.35 → v0.1.36

It has 3 new migrations, applied on the first boot. This also applies to an upgrade to `main` from v0.1.35.

- `db/migrate/20261229120000_move_channel_canvases_to_channel_documents.rb` gives channels many documents (the Docs tab): it creates the `channel_documents` and `channel_document_revisions` tables, moves every channel canvas into a document titled "Canvas" with the same id, version, times and history, points the canvases' rich text at the documents, and then removes the `channel_canvases` and `channel_canvas_revisions` tables.
- `db/migrate/20261229130000_add_skin_tone_to_users.rb` adds a nullable `users.skin_tone` column for the emoji skin tone (no backfill; empty is the default yellow).
- `db/migrate/20261229140000_create_document_comment_threads.rb` adds comments on a document's text: it creates the empty `document_comment_threads` and `document_comments` tables and changes nothing else.

Because it moves data and removes two tables, take a backup with `bin/backup` before you start it (on PostgreSQL that includes the `pg_dump`), and keep it until you have opened a channel's Docs tab and seen its "Canvas" document:

```bash
bin/backup                 # writes backups/<YYYYMMDD-HHMMSS>/
docker compose pull        # or set PARLETTO_IMAGE=ghcr.io/graffic-applications/parletto-core:v0.1.36 in .env if you pinned
docker compose up -d       # runs the migrations, then starts the server
docker compose logs web    # look for "MoveChannelCanvasesToChannelDocuments: migrated", then "Server started"
docker compose exec web bin/rails parletto:doctor
```

If you build from source, replace `docker compose pull` with:

```bash
git fetch --tags
git checkout v0.1.36
PARLETTO_REVISION=$(git rev-parse --short HEAD) docker compose build
```

The API changes:

- **Documents:** the new `/api/v1/channels/:channel_id/documents` routes list, make, read, save (`PUT { title?, body?, version }`, a `409` on a stale version), delete and show the history of a channel's documents. People only for now; bots get them later.
- **Canvas routes are legacy:** `GET` and `PUT /api/v1/channels/:channel_id/canvas` and `GET …/canvas/revisions(/:revision_id)` keep their shapes and keep working, for bot tokens too, on the channel's first document (the upgraded canvas). A channel with no documents still reads as an empty canvas at version `0`, and its first save makes a "Canvas" document.
- **Document comments:** the new `/api/v1/channels/:channel_id/documents/:document_id/comments` routes list a document's comment threads (`?resolved=true` includes resolved ones), start one on a stretch of its text (`POST { quoted_text, start_offset, end_offset, body }`, offsets in the body's text in UTF-16 code units), reply (`POST …/:thread_id/replies { body }`), resolve or reopen (`PATCH …/:thread_id { resolved }`) and delete a comment (`DELETE …/:thread_id/comments/:id`). People only for now; a bot token gets a `403`.
- **Cable:** the `canvas_update` event is now `document_update`, with `document_id` (and `deleted: true` when one is deleted). A new `document_comment` event (`document_id`, `thread_id`, `kind`: `created`, `replied`, `resolved`, `reopened` or `deleted`) goes to the channel, and `document_comment_notification` to each person a new comment is for.
- **Skin tone:** `PATCH /api/v1/users/current` takes `skin_tone` (`"neutral"` or a tone code, `"1f3fb"` to `"1f3ff"`; anything else is a `422`), and `GET /api/v1/users/current` returns it, `"neutral"` when unset.
- **Export and import:** an organization export has each channel's `documents` (title, author, version, history) in place of its `canvas`. `parletto:import:parletto` reads both, so an export from an older version still brings its canvases in, as "Canvas" documents.

Rolling back to v0.1.35 needs the backup, or first `docker compose exec web bin/rails db:rollback:primary STEP=3` on this version (`db:rollback:primary`: a plain `db:rollback` refuses in production, which has separate cache, queue and cable databases): the first step removes the comment tables (and the comments), the second drops `users.skin_tone` (people's skin tones are lost), the third moves each channel's document back into its canvas, and refuses while any channel has more than one document (delete the extra ones first). Titles are not kept.

Nothing else changes: no new settings in `.env`, and neither the Android nor the iOS app needs a new build.

### v0.1.36 → v0.1.37

It has 3 new migrations, applied on the first boot. An upgrade from v0.1.36 to v0.1.38 or `main` also runs these, then the ones in [v0.1.37 → v0.1.38](#v0137--v0138). `db/migrate/20261229150000_add_notification_sound_to_users.rb` adds a nullable `users.notification_sound` column for the desktop/web notification sound (no backfill; empty is on). `db/migrate/20261229160000_add_message_display_to_users.rb` adds a nullable `users.message_display` column for the Clean/Compact message display (no backfill; empty is Clean). `db/migrate/20261229163712_add_following_to_thread_participations.rb` adds a nullable `thread_participations.following` column for following a thread without replying (no backfill; empty follows a thread by writing or mentions, as before). They change no data, so the usual `bin/backup` before an upgrade is enough:

```bash
bin/backup                 # writes backups/<YYYYMMDD-HHMMSS>/
docker compose pull        # or set PARLETTO_IMAGE=ghcr.io/graffic-applications/parletto-core:v0.1.37 in .env if you pinned
docker compose up -d       # runs the migrations, then starts the server
docker compose exec web bin/rails parletto:doctor
```

If you build from source, replace `docker compose pull` with:

```bash
git fetch --tags
git checkout v0.1.37
PARLETTO_REVISION=$(git rev-parse --short HEAD) docker compose build
```

The API changes:

- **Notification sound:** `PATCH /api/v1/users/current` takes `notification_sound` (`true` or `false`), and `GET /api/v1/users/current` returns it, `true` when unset.
- **Message display:** `PATCH /api/v1/users/current` takes `message_display` (`"clean"` or `"compact"`; anything else is a `422`), and `GET /api/v1/users/current` returns it, `"clean"` when unset.
- **Documents for bots:** the `/api/v1/channels/:channel_id/documents` routes now work for bots in the channel too, as for a member: list, make, read, save, delete and the history. Bots can send the body as Markdown in `body_markdown` instead of HTML in `body` (sending both is a `422`), and `POST` takes an `Idempotency-Key`.
- **Document comments for bots:** bots in the channel can list a document's comment threads, start one, reply and resolve or reopen through the `/api/v1/channels/:channel_id/documents/:document_id/comments` routes. Deleting a comment stays people-only: a bot token gets a `403` there. `POST`s take an `Idempotency-Key`.
- **Bot events and outgoing webhooks:** `GET /api/v1/bot/events` takes a new cursor, `document_comments_after`, and every answer has `document_comments_cursor`; with it the feed lists `document.comment.created` and `document.comment.replied` events (`document_id`, `document_title`, `channel_id`, `thread_id`, `comment_id`, `quoted_text`, `text`, `author`, `url`, `created_at`) for people's comments on documents in the bot's channels. An outgoing webhook whose trigger words include `document.comment.created` or `document.comment.replied` (the new "Comments on documents" checkboxes) is sent those comments in its channels, as a form with the same fields. Without the new cursor or trigger words nothing changes for an existing bot or webhook.
- **Export and import:** each document in an organization export has `comments`, its comment threads (`quoted_text`, `start_offset`, `end_offset`, `author_id`, `created_at`, `updated_at`, `resolved_at`, `resolved_by_id`, and `comments` with `author_id`, `body`, `created_at`), and its `body_html` no longer has the `<mark data-comment-id>` elements. The import reads them, and still reads exports without them (it drops their marks).
- **Follow and unfollow a thread:** `POST /api/v1/channels/:channel_id/messages/:id/follow` follows the thread of a message without replying, and `DELETE …/follow` unfollows it, also one the user replied to, until they reply or are mentioned again. Both answer `{ success, following, muted }`. They are for people only: a bot token gets a `403`, and someone who isn't in the channel a `404`. A root message's JSON for a person has a new `following` field (`true` or `false`). Bots' message JSON and bot events don't change.

Rolling back to v0.1.36 needs no restore: first run `docker compose exec web bin/rails db:rollback:primary STEP=3` on this version. The first step drops `thread_participations.following` (threads followed or unfollowed by hand go back to following by writing or mentions), the second drops `users.message_display` (everyone is back on Clean), and the third drops `users.notification_sound` (people who turned the sound off get it back on).

Nothing else changes: no new settings in `.env`, and neither the Android nor the iOS app needs a new build.

### v0.1.37 → v0.1.38

It has 2 new migrations, applied on the first boot. An upgrade from v0.1.37 to v0.1.39 or `main` also runs these and nothing more; read [v0.1.38 → v0.1.39](#v0138--v0139) too. `db/migrate/20261229171742_add_convert_emoticons_to_users.rb` adds a nullable `users.convert_emoticons` column for turning typed emoticons into emoji in the composer (no backfill; empty is on). `db/migrate/20261229181437_add_quick_reactions_to_users.rb` adds a nullable `users.quick_reactions` column for the one-click reactions a person chooses (no backfill; empty shows the most recent emoji, as before). They change no data, so the usual `bin/backup` before an upgrade is enough:

```bash
bin/backup                 # writes backups/<YYYYMMDD-HHMMSS>/
docker compose pull        # or set PARLETTO_IMAGE=ghcr.io/graffic-applications/parletto-core:v0.1.38 in .env if you pinned
docker compose up -d       # runs the migrations, then starts the server
docker compose exec web bin/rails parletto:doctor
```

If you build from source, replace `docker compose pull` with:

```bash
git fetch --tags
git checkout v0.1.38
PARLETTO_REVISION=$(git rev-parse --short HEAD) docker compose build
```

The API changes:

- **Emoticons:** `PATCH /api/v1/users/current` takes `convert_emoticons` (`true` or `false`), and `GET /api/v1/users/current` returns it, `true` when unset.
- **Quick reactions:** `PATCH /api/v1/users/current` takes `quick_reactions`, a list of up to 8 emoji (`"👍"`, or `":name:"` for a custom one), or `null` for the most recent; anything else is a `422`. `GET /api/v1/users/current` returns it, `null` when unset.
- **Link previews:** `DELETE /api/v1/channels/:channel_id/messages/:id/link_preview` now also succeeds for an organization owner on anyone's message and for a bot's token on the bot's own message (still `403` for anyone else, `404` without a preview), and message JSON for people has `link_preview_removed: true` once the preview was removed (the key is absent otherwise).

Rolling back to v0.1.37 needs no restore: first run `docker compose exec web bin/rails db:rollback:primary STEP=2` on this version. The first step drops `users.quick_reactions` (people who chose their own quick reactions get the most recent ones again), and the second drops `users.convert_emoticons` (people who turned the conversion off get it back on).

Nothing else changes: no new settings in `.env`. The Android and iOS apps need a new build only for the haptic feedback (see CHANGELOG).

### v0.1.38 → v0.1.39

It has no migrations and no configuration changes, so the same `docker-compose.yml`, `.env` and volume work, and rolling back to v0.1.38 needs no restore: run v0.1.38 again, as there is no schema change. An upgrade from v0.1.38 to v0.1.40 or `main` runs no migrations either; read [v0.1.39 → v0.1.40](#v0139--v0140) too. Nothing runs a migration and no data changes, but back up first anyway, as always. With the prebuilt image:

```bash
bin/backup                 # writes backups/<YYYYMMDD-HHMMSS>/
docker compose pull        # or set PARLETTO_IMAGE=ghcr.io/graffic-applications/parletto-core:v0.1.39 in .env if you pinned
docker compose up -d       # no migrations to run; starts the server
docker compose exec web bin/rails parletto:doctor
```

If you build from source, replace `docker compose pull` with:

```bash
git fetch --tags
git checkout v0.1.39
PARLETTO_REVISION=$(git rev-parse --short HEAD) docker compose build
```

The API changes are additive, so bots and scripts need no change:

- **Channel lists:** `GET /api/v1/channels` and `GET /api/v1/channels/direct_messages` have `last_message_at` on each channel, `null` before its first message.
- **Threads:** `GET /api/v1/threads` has `muted` on each thread.

Nothing else changes: no new settings in `.env`, and neither the Android nor the iOS app needs a new build.

### v0.1.39 → v0.1.40

It has no migrations and no configuration changes, so the same `docker-compose.yml`, `.env` and volume work, and rolling back to v0.1.39 needs no restore: run v0.1.39 again, as there is no schema change. This also applies to an upgrade to `main` from v0.1.39. Nothing runs a migration and no data changes, but back up first anyway, as always. With the prebuilt image:

```bash
bin/backup                 # writes backups/<YYYYMMDD-HHMMSS>/
docker compose pull        # or set PARLETTO_IMAGE=ghcr.io/graffic-applications/parletto-core:v0.1.40 in .env if you pinned
docker compose up -d       # no migrations to run; starts the server
docker compose exec web bin/rails parletto:doctor
```

If you build from source, replace `docker compose pull` with:

```bash
git fetch --tags
git checkout v0.1.40
PARLETTO_REVISION=$(git rev-parse --short HEAD) docker compose build
```

The service worker is now registered for everyone signed in (before, only with push on or in the installed app), so each browser fetches it once on its first load after the upgrade. It keeps the last signed-in app page and its scripts and styles for opening offline, always network-first, so a deploy is never held back. The conversations kept for offline use and the unsent messages kept across a reload live in each person's browser, per user; they are harmless to an older server, so they need nothing on a rollback.

The API change is additive, so bots and scripts need no change:

- **Direct messages:** `GET /api/v1/channels/direct_messages` and the live message events of a DM have a nullable `last_message` (`id`, `user_id`, `preview` up to 120 characters, `created_at`, `kind`), `null` before the DM's first message.

Nothing else changes: no new settings in `.env`, and neither the Android nor the iOS app needs a new build.

### v0.1.40 → v0.1.41

It has no migrations and no configuration changes, so the same `docker-compose.yml`, `.env` and volume work, and rolling back to v0.1.40 needs no restore: run v0.1.40 again, as there is no schema change. This also applies to an upgrade to `main` from v0.1.40. Nothing runs a migration and no data changes, but back up first anyway, as always. With the prebuilt image:

```bash
bin/backup                 # writes backups/<YYYYMMDD-HHMMSS>/
docker compose pull        # or set PARLETTO_IMAGE=ghcr.io/graffic-applications/parletto-core:v0.1.41 in .env if you pinned
docker compose up -d       # no migrations to run; starts the server
docker compose exec web bin/rails parletto:doctor
```

If you build from source, replace `docker compose pull` with:

```bash
git fetch --tags
git checkout v0.1.41
PARLETTO_REVISION=$(git rev-parse --short HEAD) docker compose build
```

In the installed web app the service worker is now registered on signed-out pages too (before, only for people signed in), and it keeps the offline app page as soon as someone signs in. Each browser picks up the new worker on its first load after the upgrade. On a rollback an older worker ignores the new message it is sent, and what browsers keep for offline use is harmless to an older server, so it needs nothing.

The API changes are additive, so bots and scripts need no change:

- **Refused writes:** the 422 JSON for a write with a missing or stale CSRF token has a new `code: "invalid_csrf_token"`, next to the existing error message.
- **Organization header:** when the session has no current organization, the `X-Parletto-Organization-Id` request header picks it, with the same membership check as before; an organization you are not in is ignored.
- **Service worker:** it accepts a `keep-offline-shell` message from the page, and the installed web app registers it on signed-out pages too.

Nothing else changes: no new settings in `.env`, and neither the Android nor the iOS app needs a new build.

### v0.1.41 → v0.1.42

It has no migrations and no configuration changes, so the same `docker-compose.yml`, `.env` and volume work, and rolling back to v0.1.41 needs no restore: run v0.1.41 again, as there is no schema change. This also applies to an upgrade to `main` from v0.1.41. Nothing runs a migration and no data changes, but back up first anyway, as always. With the prebuilt image:

```bash
bin/backup                 # writes backups/<YYYYMMDD-HHMMSS>/
docker compose pull        # or set PARLETTO_IMAGE=ghcr.io/graffic-applications/parletto-core:v0.1.42 in .env if you pinned
docker compose up -d       # no migrations to run; starts the server
docker compose exec web bin/rails parletto:doctor
```

If you build from source, replace `docker compose pull` with:

```bash
git fetch --tags
git checkout v0.1.42
PARLETTO_REVISION=$(git rev-parse --short HEAD) docker compose build
```

On a rollback, a bookmark moved with Move left or right (or a `position`) keeps its new order on v0.1.41, as the order lives in the existing column. Browser caches from the new version are harmless to an older server, so they need nothing.

The API change is additive, so bots and scripts need no change:

- **Bookmarks:** `PATCH /api/v1/channels/:channel_id/bookmarks/:id` accepts a `position` to move a bookmark (see [docs/bots-api.md](docs/bots-api.md)).

Nothing else changes: no new settings in `.env`, and neither the Android nor the iOS app needs a new build.

### v0.1.42 → v0.1.43

It has no migrations and no configuration changes, so the same `docker-compose.yml`, `.env` and volume work, and rolling back to v0.1.42 needs no restore: run v0.1.42 again, as there is no schema change. This also applies to an upgrade to `main` from v0.1.42. Nothing runs a migration and no data changes, but back up first anyway, as always. With the prebuilt image:

```bash
bin/backup                 # writes backups/<YYYYMMDD-HHMMSS>/
docker compose pull        # or set PARLETTO_IMAGE=ghcr.io/graffic-applications/parletto-core:v0.1.43 in .env if you pinned
docker compose up -d       # no migrations to run; starts the server
docker compose exec web bin/rails parletto:doctor
```

If you build from source, replace `docker compose pull` with:

```bash
git fetch --tags
git checkout v0.1.43
PARLETTO_REVISION=$(git rev-parse --short HEAD) docker compose build
```

On a rollback, images and videos a reader hid and the playback speed they picked stay in their browser's storage; v0.1.42 ignores them, so they are harmless and need nothing. Browser caches from the new version are harmless to an older server too.

The Content-Security-Policy gains `frame-src 'self' https://www.youtube-nocookie.com https://player.vimeo.com`, so YouTube and Vimeo link previews can play in place. If your reverse proxy passes Parletto's own header, nothing changes for you. If it sets its own `Content-Security-Policy`, add that `frame-src` there (see [TLS in DEPLOYMENT.md](DEPLOYMENT.md#tls)), or those previews can't play.

There is no API change. Nothing else changes: no new settings in `.env`, and neither the Android nor the iOS app needs a new build.

### v0.1.43 → v0.1.44

It has no migrations and no configuration changes, so the same `docker-compose.yml`, `.env` and volume work, and rolling back to v0.1.43 needs no restore: run v0.1.43 again, as there is no schema change. This also applies to an upgrade to `main` from v0.1.43. Nothing runs a migration and no data changes, but back up first anyway, as always. With the prebuilt image:

```bash
bin/backup                 # writes backups/<YYYYMMDD-HHMMSS>/
docker compose pull        # or set PARLETTO_IMAGE=ghcr.io/graffic-applications/parletto-core:v0.1.44 in .env if you pinned
docker compose up -d       # no migrations to run; starts the server
docker compose exec web bin/rails parletto:doctor
```

If you build from source, replace `docker compose pull` with:

```bash
git fetch --tags
git checkout v0.1.44
PARLETTO_REVISION=$(git rev-parse --short HEAD) docker compose build
```

On a rollback, nothing needs doing: the sidebar's draft pencil, folded long messages, the highlighted chips for your own mentions and "Jump to present" are all drawn in the browser from data v0.1.43 already has, so v0.1.43 simply shows them as before. Browser caches from the new version are harmless to an older server too.

The only API change is additive, so bots and scripts need no change: the responses to posting a message, replying in a thread and editing a message gain `unresolved_mentions`, the people a mention chip names who aren't in the channel and weren't added to it, so they aren't notified (`[{"id", "username", "display_name"}]`, usually `[]`; see [docs/bots-api.md](docs/bots-api.md)). A bot that ignores unknown fields needs nothing.

Nothing else changes: no new settings in `.env`, and neither the Android nor the iOS app needs a new build.

### v0.1.44 → v0.1.45

It has no migrations and no configuration changes, so the same `docker-compose.yml`, `.env` and volume work, and rolling back to v0.1.44 needs no restore: run v0.1.44 again, as there is no schema change. This also applies to an upgrade to `main` from v0.1.44. Nothing runs a migration and no data changes, but back up first anyway, as always. With the prebuilt image:

```bash
bin/backup                 # writes backups/<YYYYMMDD-HHMMSS>/
docker compose pull        # or set PARLETTO_IMAGE=ghcr.io/graffic-applications/parletto-core:v0.1.45 in .env if you pinned
docker compose up -d       # no migrations to run; starts the server
docker compose exec web bin/rails parletto:doctor
```

If you build from source, replace `docker compose pull` with:

```bash
git fetch --tags
git checkout v0.1.45
PARLETTO_REVISION=$(git rev-parse --short HEAD) docker compose build
```

On a rollback, nothing needs doing: Esc marking the channel read, the remembered scroll position when you switch back to a channel, the repliers' faces on a thread's reply row and the floating date pill are all browser-side or computed when a page is read, from data v0.1.44 already has, so v0.1.44 simply shows what it showed before. The remembered scroll position lives in the tab's memory only. Browser caches from the new version are harmless to an older server too. On v0.1.44 an organization owner can delete a DM again.

Two API changes for bot and script authors:

- **Additive:** messages in people's reads (channel pages, a single message, a thread's root) gain `repliers`, up to three people who replied in the message's thread, whoever replied last first (`[{"id", "name", "photo_url", "bot"}]`, the shape of `message.user`; see [docs/bots-api.md](docs/bots-api.md)). Bot reads leave it out, so bots see no change.
- **Behaviour change:** `DELETE /api/v1/channels/:id` and `PATCH /api/v1/channels/:id/archive` and `/unarchive` on a DM, a group DM or a self-DM now answer **403** for everyone. They used to succeed for organization owners (and for a DM's starter). A script that deleted or archived DMs that way has to stop; a DM's member can still leave it with Close conversation in the app. Channels are unaffected.

Nothing else changes: no new settings in `.env`, and neither the Android nor the iOS app needs a new build.

### v0.1.45 → v0.1.46

It has no migrations and no configuration changes, so the same `docker-compose.yml`, `.env` and volume work, and rolling back to v0.1.45 needs no restore: run v0.1.45 again, as there is no schema change. This also applies to an upgrade to `main` from v0.1.45. Nothing runs a migration and no data changes, but back up first anyway, as always. With the prebuilt image:

```bash
bin/backup                 # writes backups/<YYYYMMDD-HHMMSS>/
docker compose pull        # or set PARLETTO_IMAGE=ghcr.io/graffic-applications/parletto-core:v0.1.46 in .env if you pinned
docker compose up -d       # no migrations to run; starts the server
docker compose exec web bin/rails parletto:doctor
```

If you build from source, replace `docker compose pull` with:

```bash
git fetch --tags
git checkout v0.1.46
PARLETTO_REVISION=$(git rev-parse --short HEAD) docker compose build
```

On a rollback, nothing needs doing: the composer's formatting keys, the navigation keys, the "N Pinned" pill, the "(edited)" time and the large emoji-only messages are all browser-side or computed when a page is read, from data v0.1.45 already has (pins and edit times included), so v0.1.45 simply shows what it showed before. Browser caches from the new version are harmless to an older server too.

One API change for bot and script authors, and it is additive: edited messages in people's message reads (a channel's messages and a thread) gain `edited_at`, the time of the last edit, next to the existing `edited` flag. Unedited messages leave it out, and bot reads leave it out entirely, so bots see no change.

Nothing else changes: no new settings in `.env`, and neither the Android nor the iOS app needs a new build.

### v0.1.46 → v0.1.47

It has no migrations and no configuration changes, so the same `docker-compose.yml`, `.env` and volume work, and rolling back to v0.1.46 needs no restore: run v0.1.46 again, as there is no schema change. This also applies to an upgrade to `main` from v0.1.46. Nothing runs a migration and no data changes, but back up first anyway, as always. With the prebuilt image:

```bash
bin/backup                 # writes backups/<YYYYMMDD-HHMMSS>/
docker compose pull        # or set PARLETTO_IMAGE=ghcr.io/graffic-applications/parletto-core:v0.1.47 in .env if you pinned
docker compose up -d       # no migrations to run; starts the server
docker compose exec web bin/rails parletto:doctor
```

If you build from source, replace `docker compose pull` with:

```bash
git fetch --tags
git checkout v0.1.47
PARLETTO_REVISION=$(git rev-parse --short HEAD) docker compose build
```

On a rollback, nothing needs doing: the slash commands, Alt+click to mark unread and the new keyboard shortcuts are all browser-side. What they change (a rename, a removed member, a read point moved back, a reaction) is stored exactly as the menus and dialogs v0.1.46 already has store it, so v0.1.46 simply shows it. Browser caches from the new version are harmless to an older server too.

No API change: /remove (or /kick) and /rename call the same endpoints as Remove from channel and the Rename dialog, with the same permissions, and Alt+click calls the same one as "Mark unread". Bots see no change.

Nothing else changes: no new settings in `.env`, and neither the Android nor the iOS app needs a new build.

### v0.1.47 → v0.1.48

It has no migrations and no configuration changes, so the same `docker-compose.yml`, `.env` and volume work, and rolling back to v0.1.47 needs no restore: run v0.1.47 again, as there is no schema change. This also applies to an upgrade to `main` from v0.1.47. Nothing runs a migration and no data changes, but back up first anyway, as always. With the prebuilt image:

```bash
bin/backup                 # writes backups/<YYYYMMDD-HHMMSS>/
docker compose pull        # or set PARLETTO_IMAGE=ghcr.io/graffic-applications/parletto-core:v0.1.48 in .env if you pinned
docker compose up -d       # no migrations to run; starts the server
docker compose exec web bin/rails parletto:doctor
```

If you build from source, replace `docker compose pull` with:

```bash
git fetch --tags
git checkout v0.1.48
PARLETTO_REVISION=$(git rev-parse --short HEAD) docker compose build
```

On a rollback, nothing needs doing: the new keyboard shortcuts (Ctrl/⌘+U, ⌘/Ctrl+G and F, ⌘/Ctrl+Shift+I and ., keyboard focus on messages, Ctrl/⌘+N) are all browser-side and store nothing of their own. A file attached with Ctrl/⌘+U is uploaded exactly as the attach button uploads it, so v0.1.47 simply shows it. Browser caches from the new version are harmless to an older server too.

No API change: the shortcuts open the file chooser, the search, the details, New message and the messages the app already has, and call the same endpoints those already call. Bots see no change.

Nothing else changes: no new settings in `.env`, and neither the Android nor the iOS app needs a new build.

### v0.1.48 → v0.1.49

It has no migrations and no configuration changes, so the same `docker-compose.yml`, `.env` and volume work, and rolling back to v0.1.48 needs no restore: run v0.1.48 again, as there is no schema change. This also applies to an upgrade to `main` from v0.1.48. Nothing runs a migration and no data changes, but back up first anyway, as always. With the prebuilt image:

```bash
bin/backup                 # writes backups/<YYYYMMDD-HHMMSS>/
docker compose pull        # or set PARLETTO_IMAGE=ghcr.io/graffic-applications/parletto-core:v0.1.49 in .env if you pinned
docker compose up -d       # no migrations to run; starts the server
docker compose exec web bin/rails parletto:doctor
```

If you build from source, replace `docker compose pull` with:

```bash
git fetch --tags
git checkout v0.1.49
PARLETTO_REVISION=$(git rev-parse --short HEAD) docker compose build
```

On a rollback, nothing needs doing: the new keys (Ctrl/⌘+, and Ctrl/⌘+Shift+E, E/R/T/P/A/M/Delete on a focused message, Ctrl/⌘+Shift+C and Ctrl/⌘+Shift+V in the composer) and `/open` are all browser-side and store nothing of their own. An edit, reaction, pin, save, read point or deletion made with a key is stored exactly as the message menu stores it, and a DM opened with `/open @person` is the same DM New message creates, so v0.1.48 simply shows them. Browser caches from the new version are harmless to an older server too.

No API change: the keys call the same endpoints as the message menu, and `/open` uses the same channel search, DM lookup and DM creation calls as the channel browser and New message. Bots see no change.

Nothing else changes: no new settings in `.env`, and neither the Android nor the iOS app needs a new build.

### v0.1.49 → v0.1.50

It has no migrations and no configuration changes, so the same `docker-compose.yml`, `.env` and volume work, and rolling back to v0.1.49 needs no restore: run v0.1.49 again, as there is no schema change. This also applies to an upgrade to `main` from v0.1.49. Nothing runs a migration and no data changes, but back up first anyway, as always. With the prebuilt image:

```bash
bin/backup                 # writes backups/<YYYYMMDD-HHMMSS>/
docker compose pull        # or set PARLETTO_IMAGE=ghcr.io/graffic-applications/parletto-core:v0.1.50 in .env if you pinned
docker compose up -d       # no migrations to run; starts the server
docker compose exec web bin/rails parletto:doctor
```

If you build from source, replace `docker compose pull` with:

```bash
git fetch --tags
git checkout v0.1.50
PARLETTO_REVISION=$(git rev-parse --short HEAD) docker compose build
```

On a rollback, nothing needs doing: S on a focused message, F6 and Shift+F6, and the `/shortcuts`, `/prefs`, `/invite_people` and `/remind list` commands are all browser-side and store nothing of their own. A forward sent with S is the same message the Forward menu item sends, an invitation sent from the form `/invite_people` opens is the same as one sent from Settings → Members, and a reminder deleted from the `/remind list` dialog is cancelled exactly as from the Saved page, so v0.1.49 simply shows the result. Browser caches from the new version are harmless to an older server too.

No API change: S uses the Forward dialog's existing calls, `/invite_people` opens the existing members page, and `/remind list` reads and cancels reminders through the existing reminders list. Bots see no change.

Nothing else changes: no new settings in `.env`, and neither the Android nor the iOS app needs a new build.

### v0.1.50 → v0.1.51

It has 2 new migrations, applied on the first boot. This also applies to an upgrade from v0.1.50 to `main` until a newer note says otherwise. `db/migrate/20261231094217_add_notification_previews_to_users.rb` adds `users.notification_previews` (boolean, default true, not null), for "Include a preview of the message in each notification" in Settings → Notifications. Existing users get it on, so their notifications don't change. `db/migrate/20261231152317_add_alias_targets_to_custom_emojis.rb` adds two empty columns to `custom_emojis` for custom emoji aliases: `alias_target_id` (a reference to another custom emoji, whose deletion deletes the alias) and `alias_emoji` (string). Existing emoji are unchanged. Neither migration changes other data, so the usual `bin/backup` before an upgrade is enough:

```bash
bin/backup                 # writes backups/<YYYYMMDD-HHMMSS>/
docker compose pull        # or pin PARLETTO_IMAGE in .env
docker compose up -d       # runs the migration, then starts the server
docker compose exec web bin/rails parletto:doctor
```

The API changes:

- **Message previews:** `PATCH /api/v1/users/current` takes `notification_previews` (`true` or `false`; null is refused with 422), and `GET /api/v1/users/current` returns it.
- **In-app notifications:** for someone with previews off, the `new_message`, `mention` and `thread_reply` events have a null `message_preview` and `preview_hidden: true`, and a `document_comment_notification` has no `preview` and `preview_hidden: true`. Everyone else's events are unchanged, and the `message` in them still carries the full message.
- **Custom emoji aliases:** each emoji in `GET /api/v1/custom_emojis` (and in `POST`'s response) has `alias_for`: null for an emoji with an image, or what an alias names, a standard emoji (`"👍"`) or a custom one (`":shipit:"`). An alias of a custom emoji has that emoji's `url`, so a client that ignores `alias_for` shows it as the image; an alias of a standard emoji has a null `url`, and older clients already skip emoji without one. `POST /api/v1/custom_emojis` with `name` and `alias_for` (and no image) adds an alias; an unknown target, a target in another organization or text that isn't an emoji is a 422. A reaction with an alias (`":lgtm:"`, in `POST` or `DELETE` of a message's reactions) is stored, broadcast and returned as its emoji (`"👍"`), so bots never see `":lgtm:"` in a reaction.

Rolling back to v0.1.50 needs no restore: first run `docker compose exec web bin/rails db:rollback:primary STEP=2` on this version, which removes the alias columns from `custom_emojis` and `users.notification_previews` (people who turned previews off get them back). Delete any aliases first (Organization settings → Emoji): rolled back with them in place, they would stay as custom emoji without an image, which v0.1.50 lists but can't show.

Nothing else changes: no new settings in `.env`, and neither the Android nor the iOS app needs a new build.

### v0.1.51 → main

Until v0.1.52 is released, this applies to an upgrade from v0.1.51 to `main`. It has 1 new migration, applied on the first boot. `db/migrate/20261231163847_add_display_name_to_users.rb` adds `users.display_name` (string, null), for the optional "Display name" in Settings → About Me (Slack's display name). Everyone starts without one, so every name shows as before. The migration changes no other data, so the usual `bin/backup` before an upgrade is enough:

```bash
bin/backup                 # writes backups/<YYYYMMDD-HHMMSS>/
docker compose pull        # or pin PARLETTO_IMAGE in .env
docker compose up -d       # runs the migration, then starts the server
docker compose exec web bin/rails parletto:doctor
```

The API changes, all of them additions. A user's `name` is still the full name wherever a user record is returned; where a name is shown for someone's messages it is now their display name when they set one:

- **Users:** `GET` and `PATCH /api/v1/users/current` return `display_name` (null unless set) and `shown_name` (the display name, or else the full name), and `PATCH` takes `display_name` (blank clears it; more than 50 characters is a 422).
- **Members and people:** `GET /api/v1/channels/:id/members` (paged or not), `GET /api/v1/channels/dm_members` and `GET /api/v1/people` add `display_name` to each person; `name`, the order and the member cursor stay on the full name. `GET /api/v1/people?q=` also matches the display name.
- **Message authors:** a message's `user.name` (in channel, thread, search, pin, saved, mention and reminder payloads and the live message events) is the author's display name when set, and the message's `user` adds `full_name` and `display_name`. @mentions still match the full name, so a bot that mentions a message's author by `user.name` should switch to `user.full_name`. So are the reaction user names, the typing event's `user_name`, the `sender_name` of thread reply and new message notifications, and push titles and bodies.
- **DM names:** a DM's `name` and its `members[].name` in the channel lists, and `dm_display_name` in the `new_channel` event, use the other members' display names.
- **Search:** `from:` and `in:@` match the display name as well as the full name.

Rolling back to v0.1.51 needs no restore: first run `docker compose exec web bin/rails db:rollback:primary STEP=1` on this version, which removes `users.display_name`; everyone is shown by their full name again.

Nothing else changes: no new settings in `.env`, and neither the Android nor the iOS app needs a new build.
