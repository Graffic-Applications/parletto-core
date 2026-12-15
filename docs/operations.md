# Running Parletto day to day

The [README](../README.md#self-host-with-docker) covers installing, checking, upgrading and backing up a Docker Compose install, [docs/self-hosting.md](self-hosting.md) the other operator tasks and [docs/sizing.md](sizing.md) how far one container goes. This page says what a healthy install looks like after a week of use and what to do when it doesn't.

Run every command here from the directory that holds `docker-compose.yml`. With `docker run`, use `docker exec parletto ...` and `docker logs parletto` instead of `docker compose exec web ...` and `docker compose logs web`.

The numbers on this page come from a 2-hour soak of the published v0.1.10 image on SQLite, installed as the README says (PCORE-631): three people and a bot posting about 19 messages a minute across three channels and a DM, a thread reply, a search and a channel page load every minute or so, an image upload every 10 minutes and two browser tabs connected the whole time. They are what we measured, not limits or promises.

## Run the doctor first

Whatever looks wrong, start here:

```bash
docker compose exec web bin/rails parletto:doctor
```

The first lines name the version and commit, Ruby, Rails, Node and the database, then the architecture and `Docker Compose`. Every check below them is one OK, WARN or FAIL line with the fix, and the last line counts them. It changes nothing and exits 1 when something FAILs, so cron or a monitor can run it. [Check your install](../README.md#check-your-install) lists every check.

A healthy install a week in says `All checks passed.`, or `0 failures` with warnings you know about: without SMTP, Mail and Host stay warnings, and Last backup is OK as long as `bin/backup` ran in the last 2 days. In the soak it exited 0 at every 5-minute sample. The lines that matter from week to week:

- **Disk space**: how much is free under `/rails/storage`. WARNs below 1 GB.
- **Last backup**: when `bin/backup` last ran. WARNs after 2 days, or when it never has.
- **Jobs**: `N Solid Queue processes running; M recurring tasks on schedule.` FAILs when no worker has checked in for 5 minutes, or when a recurring task (reminders, send later, cleanup) is late. See [Background jobs](#background-jobs).
- **Integrity**: `PRAGMA integrity_check` on the main SQLite database. A FAIL here means stop the app and restore the newest good backup.

Organization settings → **Server health** shows the same checks in the app; see [docs/self-hosting.md](self-hosting.md#server-health-in-the-app).

## Memory

```bash
docker stats --no-stream $(docker compose ps -q web)
```

`MEM USAGE` is the whole container: Thruster, Puma and the Solid Queue job runner. What we measured:

| | At boot | After 1 hour | After 2 hours |
| --- | ---: | ---: | ---: |
| Container (`docker stats`) | 476 MiB | 559 MiB | 574 MiB |
| Puma process alone | 235 MiB | 279 MiB | 291 MiB |

Most of the growth is in the first half hour, while Ruby warms up its caches: 476 to 535 MiB in the first 20 minutes, then under 7 MiB over the last half hour. The hosted install at app.parletto.com shows the same curve over longer runs: about 460 MiB at boot and about 577 MiB, flat, after a day. A restart starts the curve again.

So expect a few hundred MiB more than at boot after the first day, then a flat line. What to look into is memory that keeps climbing day after day without flattening, or a container that restarts on its own: the kernel stopped it for using too much memory. [The container restarts and its log shows no error](../DEPLOYMENT.md#troubleshooting) says how to confirm that, and [Server requirements](../DEPLOYMENT.md#server-requirements) gives the minimum: 2 GB of RAM.

## Container logs

The app logs every request and error to standard output, and Docker keeps that in a JSON file per container, on Linux under `/var/lib/docker/containers/<container id>/<container id>-json.log` (inside the Docker Desktop VM on a Mac).

Read it with:

```bash
docker compose logs --tail 200 web          # the latest 200 lines
docker compose logs -f --tail 50 web        # follow it while you reproduce a problem
docker compose logs --since 1h web          # the last hour
```

Since v0.1.3, `docker-compose.yml` caps it:

```yaml
    logging:
      driver: json-file
      options:
        max-size: "10m"
        max-file: "5"
```

Docker starts a new file every 10 MB and keeps the newest 5, so the log never takes more than about 50 MB. The soak wrote 7.3 MB of log in 2 hours; 20 people posting once a second write about 13 MB an hour. `docker compose logs` reads only what is still kept, so after a week of use the oldest requests are gone. Copy out what you need to keep.

The cap applies once `docker compose up -d` recreates the container. An install that started from an older `docker-compose.yml`, or a `docker run` container, has no cap: add the same `logging:` block under `web:` (or `--log-opt max-size=10m --log-opt max-file=5` to `docker run`), then recreate the container. `sudo du -sh /var/lib/docker/containers/*/*-json.log` shows how big each log is now.

## Disk

What grows, all of it in the `parletto_storage` volume unless noted:

- **Uploads** stored on local disk, as plain files under `/rails/storage` next to the databases (with [Cloudflare R2](../DEPLOYMENT.md#file-uploads-local-disk-or-cloudflare-r2) they are not on the server at all).
- **The SQLite databases**: `production.sqlite3` (people, channels, messages; about 750 bytes a message, see [docs/sizing.md](sizing.md#what-degrades-first-and-how-you-notice)), plus `production_cache`, `production_queue` and `production_cable`. An hourly task clears jobs that finished over a day ago, and live updates are kept for an hour, so the last three stay small.
- **SQLite's write-ahead logs**, the `*.sqlite3-wal` files next to each database. SQLite folds them back into the database as it goes, so they stay bounded: in the soak each one reached about 4 MB in the first 10 minutes and stayed there for 2 hours.
- **The `parletto_postgres` volume**, with [PostgreSQL](../README.md#use-postgresql) only: the main database lives there instead of in `production.sqlite3`.
- **Backups**: `bin/backup` writes them on the host, in `backups/` next to `docker-compose.yml` (or `BACKUP_DIR`). Each is a full copy of the databases and the local uploads, and without `--keep N` every one is kept.
- **The container log**, capped at about 50 MB as [above](#container-logs).

In the soak the whole volume went from 13 MB to 27 MB over 2 hours and 2,300 messages. Check yours with:

```bash
docker compose exec web df -h /rails/storage                        # free space; the doctor's Disk space line
docker compose exec web du -sh /rails/storage                       # the whole volume
docker compose exec web sh -c 'du -sh /rails/storage/*'             # databases, WALs and upload folders
docker compose exec web sh -c 'ls -lh /rails/storage/*.sqlite3-wal' # the WALs alone
du -sh backups                                                      # backups on the host
docker system df -v                                                 # every volume, image and container's size
```

With PostgreSQL, `docker compose exec db du -sh /var/lib/postgresql/data` shows the database's size. In `docker system df -v` the volumes are named after the Compose project, the directory's name unless `COMPOSE_PROJECT_NAME` sets it, such as `parletto-core_parletto_storage`.

To free space, keep fewer backups (`bin/backup --keep N`), copy older ones off the server, or set a message retention period (Settings → Details). Old images from earlier upgrades also take space: `docker image prune` removes the ones a `docker compose pull` left untagged. If the disk fills anyway, nothing saved is lost and the app works again as soon as there is room; see [Disk full](../DEPLOYMENT.md#troubleshooting). Never run `docker compose down -v` or `docker volume rm` to make room: they delete the databases and uploads.

## Background jobs

The Solid Queue job runner runs inside the web process (`SOLID_QUEUE_IN_PUMA=true` in `docker-compose.yml`). It closes polls, delivers reminders and send-later messages, fetches link previews, sends away emails and pushes, tells large organizations about new messages and runs the hourly and daily cleanups. [Background jobs](../DEPLOYMENT.md#background-jobs-required) lists what stops without it.

The doctor's Jobs line checks that it runs: OK when a worker has checked in within the last 5 minutes and every recurring task in `config/recurring.yml` ran when it was due, a FAIL naming the late tasks otherwise. It does not count failed jobs. A job fails when it raised an error on every retry it had; it is then kept, with its error, until someone retries or discards it. In the soak none failed and nothing waited in the queue at any sample.

To count what is waiting and what failed:

```bash
docker compose exec web bin/rails runner 'puts "ready: #{SolidQueue::ReadyExecution.count}, scheduled: #{SolidQueue::ScheduledExecution.count}, running: #{SolidQueue::ClaimedExecution.count}, failed: #{SolidQueue::FailedExecution.count}"'
```

`ready` is jobs waiting for the runner; it should be at or near 0. A number that only grows means the runner is stuck or not running. `scheduled` is jobs set for later, such as send-later messages, and can be any size. To see the latest failures:

```bash
docker compose exec web bin/rails runner 'SolidQueue::FailedExecution.order(:id).last(10).each { |f| puts "#{f.id}  #{f.created_at}  #{f.job.class_name}  #{f.exception_class}: #{f.message}" }'
```

Search the log for the same time to see what led up to it. Once the cause is fixed, run one again with `SolidQueue::FailedExecution.find(ID).retry`, or discard it with `SolidQueue::FailedExecution.find(ID).discard`. Paste the output into a [bug report](../README.md#something-not-working) if a job keeps failing.

## On a 5xx or a stuck job

1. **Run the doctor** and fix any FAIL it names. With PostgreSQL, a 500 on every page while `/up` answers 200 is usually [PostgreSQL is down](../DEPLOYMENT.md#troubleshooting).
2. **Read the log** around the error: `docker compose logs --since 15m web`. A 500 logs `Completed 500` with the exception and a `request_id`. A `"status":502` line for a request Rails answered `Completed 200` is a browser that went away, not an error.
3. **Restart the web container**: `docker compose restart web`. It stops Puma and the job runner and starts them again. `/up` answers again within seconds.
4. **If that doesn't help, stop and start the whole install**: `docker compose down`, then `docker compose up -d`. This recreates the containers, so it also picks up changes to `.env` and `docker-compose.yml`, which `restart` doesn't. With PostgreSQL it restarts the `db` service too, and `web` waits until it is healthy. Never add `-v` to `down`: it deletes the volumes.
5. **Run the doctor again**, then [open an issue](../README.md#something-not-working) with its output and the log lines if the problem comes back.

What a restart keeps: everything in the volumes. That is the databases (messages, accounts, files, invitations), the uploads on local disk, sign-in sessions, which are in the database, so nobody has to sign in again, and the job queue, so jobs waiting or scheduled run once the runner is back. Open browser tabs and apps lose their live connection for a moment, reconnect on their own and fetch the messages they missed. `docker compose up -d` also runs any pending migrations on start. The upgrade rehearsal (PCORE-626) replaced the container with a new image and back again this way: messages, an attachment and an invite link were all there afterwards, and `/up` answered 4 seconds after `docker compose up -d`.

What it loses: requests in flight at that moment. A job still running when the container stops goes back in the queue and runs again. If the container was killed instead of stopped (out of memory, or `docker kill`), that job becomes a failed job with `ProcessPrunedError` a few minutes later, which you can retry as [above](#background-jobs). A recurring task whose time passed while the app was down waits for its next time.

## Planned restarts

Restart when a change only takes effect on boot: after editing `.env` or `docker-compose.yml`, use `docker compose down` then `docker compose up -d`, since `restart` doesn't read them again, and after an upgrade, which [Upgrade](../README.md#upgrade) covers. A restart is not a fix for memory that keeps growing: it only starts the curve in [Memory](#memory) again, and memory that never flattens is worth looking into, not restarting away.

What one costs, from a run of the published v0.1.10 image with PostgreSQL under the same load as the soak above (PCORE-633), one restart of each kind about 1.5 hours in:

| | `/up` answers 200 | Container healthy, doctor exit 0 | 5xx responses |
| --- | ---: | ---: | ---: |
| `docker compose restart web` | 2.3 s | 8.6 s | 2 |
| `docker compose stop`, then `docker compose start` | 8.2 s | 14.5 s | 2 |

So expect about 9 seconds for `restart web` and about 15 for the whole stack, counted from the command until Docker reports the container healthy and the doctor passes. The stop and start includes PostgreSQL, which `web` waits for. The 5xx responses all fell inside those windows and none outside them. Both Action Cable clients reconnected on their own each time, Solid Queue came back with 4 processes and 0 failed jobs, and memory dropped from 571 MiB to 479 MiB after `restart web` and climbed again from there. Outside the two restarts the run looked like the SQLite soak at the top of this page: 0 5xx, 0 failed jobs and doctor exit 0 at every sample. This is one run on one small machine, not a guarantee.

## When to resize

Memory that stays flat at a few hundred MiB over boot, a doctor with no FAIL and a disk that grows with uploads and messages is a healthy install. If pages get slow as more people join, the job runner falls behind (`ready` keeps growing), the container is killed for memory, or the disk fills faster than you can free it, read [docs/sizing.md](sizing.md): it says what one container holds, what slows down first and how you notice, and where one server stops being the right fit.
