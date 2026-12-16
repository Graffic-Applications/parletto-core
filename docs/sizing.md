# Sizing: how far one container goes

Parletto keeps everything in SQLite on one server: messages, the job queue, the cache and the WebSocket pub/sub. This page answers "will this hold my team?" with numbers measured on a seeded organization, says what slows down first and how you would notice, and says where the setup stops scaling.

All numbers come from `main` at commit `b1af57c4`, except [Sending a message](#sending-a-message), which was measured after PCORE-472, and [Replying, editing and deleting](#replying-editing-and-deleting), measured after PCORE-497, [Reactions, pins and bookmarks](#reactions-pins-and-bookmarks), measured after PCORE-500, and [Renames, topics and poll votes](#renames-topics-and-poll-votes), measured after PCORE-501. v0.1.2 is much older: it has no full-text search and none of the later speed fixes, so these numbers do not describe it.

## The measurements

`script/perf_seed.rb` creates one organization: 200 people, 50 channels plus about 200 DMs, 180 days of history, threads, reactions, mentions and pins. Three busy channels get 20% of the messages each and everyone is in them. `script/perf_bench.rb` then signs in as the owner and times each endpoint 20 times through the whole Rails stack, after 3 warm-up requests. That covers routing, middleware, the controller, SQL and JSON, but not Puma or the network. Each size was seeded into a fresh database file and benched three times. The table gives the median of the three runs' p50 and p95, in milliseconds.

Machine: Apple M1 Max (10 cores), 64 GB RAM, internal SSD, macOS 27. Ruby 3.4.11, SQLite 3.54.1 (sqlite3 gem 2.10.2), production mode. A small VPS has slower cores and disks, so expect higher numbers there. [Measure your own install](#measure-your-own-install) shows how to run the same bench on your hardware.

| Endpoint (p50 / p95 ms) | 50k messages | 500k messages | 2M messages |
| --- | ---: | ---: | ---: |
| Channel open: channel details | 14.1 / 25.7 | 15.3 / 20.2 | 14.9 / 18.8 |
| Channel open: latest messages | 11.2 / 15.2 | 14.9 / 21.6 | 12.5 / 15.5 |
| Scroll back: page from mid-history | 12.2 / 14.3 | 16.7 / 19.5 | 24.9 / 27.6 |
| Thread open (about 40 replies) | 21.7 / 37.2 | 22.6 / 30.2 | 21.8 / 26.0 |
| Catch-up after reconnect (25 missed messages) | 13.0 / 27.1 | 16.0 / 30.5 | 13.8 / 26.4 |
| Search: common word, whole organization | 15.2 / 16.3 | 22.8 / 24.4 | 37.4 / 40.0 |
| Search: rare word | 2.5 / 3.1 | 2.6 / 2.9 | 2.6 / 3.2 |
| Search: no match | 1.5 / 1.7 | 1.5 / 1.7 | 1.7 / 1.9 |
| Unreads page | 3.2 / 7.2 | 14.5 / 16.8 | 14.7 / 18.3 |
| Threads page | 6.3 / 7.7 | 23.0 / 24.9 | 79.7 / 83.0 |
| Mentions page | 39.9 / 59.2 | 41.7 / 49.6 | 40.5 / 53.4 |
| Dashboard (home) | 12.4 / 21.0 | 13.6 / 28.4 | 25.6 / 34.5 |

"Catch-up after reconnect" is the request the web app sends when its WebSocket comes back: the messages after the newest one it has, plus the loaded messages that were edited or deleted while it was away. It is the only row not in `perf_bench.rb` itself.

### Sending a message

Sending used to cost about 2 ms per person in the organization, because the sender's request told everyone who can see a public channel, one person at a time. Now the work for everyone is done in a few batched queries. Once a message has more than 100 recipients, which means a public channel in an organization of over 100 people, that work runs in a background job (`MessageFanoutJob`). The sender gets their response straight away, and everyone else gets the message over the WebSocket a moment later. With 1,000 people the first of them got it about 0.55 s after it was sent and the last about 0.8 s after. Smaller audiences are still told inside the request.

Measured with 500k messages, 20 sends per row (p50 / p95 ms). "Before" is `main` without PCORE-472. The 9-person public channel is still seen by the whole organization.

| Send (p50 / p95 ms) | 200 people, before | 200 people, now | 1,000 people, before | 1,000 people, now |
| --- | ---: | ---: | ---: | ---: |
| Public channel everyone is in | 396 / 448 | 33 / 48 | 1,609 / 1,678 | 34 / 59 |
| Public channel with 9 members | 378 / 400 | 15 / 33 | 1,546 / 1,595 | 15 / 36 |
| Private channel (9 or 23 members) | 26 / 47 | 16 / 32 | 41 / 72 | 20 / 32 |
| The fan-out job itself (job runner, not the request) | | 31 / 63 | | 83 / 108 |

### Replying, editing and deleting

Thread replies, replies also sent to the channel, edits and deletions used to have the same per-person cost, and a reply or a deletion cost more than a send. Since PCORE-497 they take the same batched queries at any size, and above 100 recipients their telling runs in `MessageFanoutJob` too. Measured with 100k messages, 15 runs per row (p50 / p95 ms), in a public channel everyone is in. "Before" is `main` without PCORE-497.

| Request (p50 / p95 ms) | 200 people, before | 200 people, now | 1,000 people, before | 1,000 people, now |
| --- | ---: | ---: | ---: | ---: |
| Thread reply | 53 / 71 | 34 / 49 | 297 / 349 | 26 / 45 |
| Thread reply, also sent to the channel | 349 / 414 | 23 / 40 | 1,794 / 2,009 | 25 / 31 |
| First reply in a thread (every member starts following its count) | 84 / 92 | 20 / 37 | 580 / 624 | 44 / 57 |
| Edit | 11 / 23 | 10 / 22 | 25 / 27 | 11 / 14 |
| Delete | 214 / 256 | 9 / 18 | 1,062 / 1,116 | 16 / 20 |
| The fan-out job for a reply also sent to the channel | | 34 / 40 | | 83 / 94 |
| The fan-out job for a deletion | | 28 / 29 | | 73 / 74 |

### Reactions, pins and bookmarks

Reactions, pins and bookmarks took no per-person queries, but they still sent one live update per person inside the request. Since PCORE-500 they send it from `ChannelFanoutJob` above 100 recipients, after any message fan-out that came before it in the same channel. Measured with 100k messages, 20 runs per row (p50 / p95 ms), in a public channel everyone is in. "Before" is `main` without PCORE-500.

| Request (p50 / p95 ms) | 200 people, before | 200 people, now | 1,000 people, before | 1,000 people, now |
| --- | ---: | ---: | ---: | ---: |
| React to a message | 16 / 30 | 12 / 20 | 31 / 40 | 12 / 20 |
| Pin a message | 10 / 16 | 10 / 28 | 24 / 31 | 10 / 24 |
| Add a bookmark | 8 / 21 | 5 / 16 | 20 / 34 | 5 / 17 |
| The fan-out job (one payload for everyone) | | 4 / 5 | | 16 / 17 |

### Renames, topics and poll votes

A rename, a topic change or a posting change sends the same update to everyone who can see the channel, and a poll vote sends the new counts to each of the channel's members with their own choice. Both used to go out inside the request. Since PCORE-501 a channel change goes from `ChannelFanoutJob` and a vote from `PollFanoutJob` above 100 recipients, after any message fan-out that came before it in the same channel. A vote also used to build each member's payload from scratch, which cost the request time per member and per vote. It now builds the counts once. Measured with 100k messages and 1,000 people, 20 runs per row (p50 / p95 ms), in a public channel everyone is in, with a poll half of them have voted in. "Before" is `main` without PCORE-501. A topic or posting change sends what a rename does.

| Request (p50 / p95 ms) | 1,000 people, before | 1,000 people, now |
| --- | ---: | ---: |
| Rename a channel | 26 / 36 | 18 / 31 |
| Vote in a poll | 325 / 337 | 16 / 30 |
| The rename's fan-out job (one payload for everyone) | | 18 / 21 |
| The vote's fan-out job (one payload per member) | | 20 / 24 |

The database and what a backup costs, per size:

| | 50k messages | 500k messages | 2M messages |
| --- | ---: | ---: | ---: |
| `production.sqlite3` | 38 MB | 377 MB | 1.5 GB |
| Consistent copy (`sqlite3 .backup`, the step `bin/backup` runs per database) | 0.2 s | 1.0 s | 3.8 s |
| `.tar.gz` of that copy (what `bin/backup --archive` adds) | 15 MB, 1.3 s | 139 MB, 12 s | 552 MB, 52 s |
| `PRAGMA integrity_check` (run by `parletto:doctor`) | 0.6 s | 6 s | 26 s |

A message takes about 750 bytes on disk: its text, its rich-text body and the full-text search index are each about a third. Uploaded files come on top of that, at their own size.

## What one container holds comfortably

- **Messages: millions.** At 2 million messages every request in the table stays under 85 ms p95, and opening a channel, a thread or catching up costs the same as at 50k. Channel pages are read by index from the newest message down, so a channel's history length barely matters.
- **People: a thousand or so.** Every read above was measured with 200 people. At 1,000 people the Unreads page and the member lists stay under 20 ms (PCORE-473). Sending a message in a public channel takes about 35 ms at 200 or 1,000 people (it took 0.4 s and 1.5 s before PCORE-472), and replying, editing or deleting about 10 to 45 ms (up to 1.8 s before PCORE-497). Telling everyone else still grows with the organization, but that runs in the job runner (see [What degrades first](#what-degrades-first-and-how-you-notice)).
- **Open connections: thousands.** With 200, 1,000 and 2,000 WebSockets open to one Puma process (each one a signed-in browser tab), a new message in a 200-person channel reached every one of them about 0.5 s after it was sent. The first and last socket were 2 to 70 ms apart, and nearly all of the 0.5 s was the send itself. That was measured before PCORE-472, when the send told everyone inside the request. Puma's memory went from 193 MB with 200 sockets to 306 MB with 2,000. With nothing happening, holding 2,000 open sockets cost about 4% of one core.
- **Uploads: as much as the disk holds.** Files are stored as plain files next to the databases (50 MB per file at most, 10 files per message), so they cost disk space and backup time but no database work. With [Cloudflare R2](../DEPLOYMENT.md#file-uploads-local-disk-or-cloudflare-r2) they cost nothing on the server.

The recommended server in [DEPLOYMENT.md](../DEPLOYMENT.md#server-requirements) (2 GB RAM, 2 cores, 20 GB disk) fits all of that: Puma used about 200 to 300 MB in these runs, and 20 GB holds several million messages and a few backups of them, before uploads.

## What degrades first and how you notice

1. **Telling a large organization about a message.** Everyone who can see a public channel is told about each new message in it, and for a public channel that is every member of the organization. Over 100 recipients this runs in the job runner, not in the sender's request: about 30 ms of work per message at 200 people and 80 ms at 1,000, plus writing two WebSocket messages per person. The sender doesn't wait for it. You notice it as other people seeing a message a little later (about 0.5 to 0.8 s at 1,000 people), and, when many people post at once, as the job runner falling behind. If the job runner isn't running, messages to more than 100 people only show up for others when they reload.
2. **Lists that show the whole organization.** Channel member lists, the DM picker and Settings → Members send everyone at once, about 90 bytes a person (175 bytes in Settings → Members). At 1,000 people they take 4 to 16 ms, and the Unreads page 13 ms. Before PCORE-473 the Unreads page took 211 ms at 1,000 people and those lists 15 to 30 ms. They grow in step with the organization, so you notice it, at several thousand people, as the member list and the DM picker filling in a beat late. Bots can page a channel's members with `?limit=` ([List a channel's members](bots-api.md#list-a-channels-members)).
3. **Searching for common words.** Search uses SQLite's full-text index, so rare words and no-match searches stay at a few milliseconds. A common word has to rank many hits: 15 ms at 50k messages, 37 ms at 2M. The Threads page grows the same way, to 80 ms at 2M.
4. **Backups and the doctor.** The consistent copy is fast (4 s at 1.5 GB), but `bin/backup` also copies every database file out of the container and tars the uploads, and `--archive` gzips it all: 52 s for a 1.5 GB database alone. `parletto:doctor` runs `PRAGMA integrity_check`, which took 26 s at 2M messages. You notice it as a nightly backup that takes minutes, and as backups that fill the disk if you keep many of them (`bin/backup --keep N`).
5. **Disk.** Messages grow the database by about 750 bytes each, uploads by their size, and every backup kept on the server adds a copy of both. SQLite and uploads stop working when the disk is full. `parletto:doctor` warns when less than 1 GB is free.

Catch-up after a reconnect did not degrade at any size measured: the web app asks only for what it missed, in pages of at most 100 messages.

## Knobs that exist today

- **Cloudflare R2 for uploads.** Moves files off the server's disk and out of `bin/backup`, and serves them from Cloudflare's CDN. It does not make the app itself faster. Setup: [DEPLOYMENT.md](../DEPLOYMENT.md#file-uploads-local-disk-or-cloudflare-r2) and [docs/r2-setup.md](r2-setup.md).
- **Message retention** (Settings → Details, since v0.1.3). An organization can delete messages older than 30, 90 or 365 days. That bounds database size, backup time and search work. It needs the job runner.
- **Upload purge** (since v0.1.3). Background jobs delete the attachments of deleted messages, and every hour the files that were uploaded from the composer but never sent. Nothing to configure, but it needs the job runner. See [Background jobs](../DEPLOYMENT.md#background-jobs-required).
- **Solid Queue in Puma** (`SOLID_QUEUE_IN_PUMA=true`, the Docker Compose default). Runs background jobs inside the web process, so one container is the whole install. Running `bin/jobs` in a second container on the same volume instead moves link previews, web pushes, webhooks, the recurring jobs and the fan-out of messages to more than 100 people off the web process's CPU. It does not change how long the send itself takes, because the sender's request no longer waits for the fan-out.
- **`WEB_CONCURRENCY` / `RAILS_MAX_THREADS` / `JOB_CONCURRENCY`** (see [Environment variables](../README.md#environment-variables)). More Puma threads or workers let more requests run at once on a server with spare cores, for example several people sending at the same moment. They were not measured for this page. All processes must run on the same host and volume.
- **`PARLETTO_*` settings.** `PARLETTO_PORT` (which host port Compose publishes), `PARLETTO_SIGNUP` (since v0.1.3; who can sign up) and `PARLETTO_DOCTOR_OFFLINE` (since v0.1.3; skips the doctor's network check). None of them changes capacity.
- **Backups.** `bin/backup` (since v0.1.3) takes `--keep N` to delete all but the newest N backups, and `BACKUP_DIR` to write them to another disk. See [Back up and restore](../README.md#back-up-and-restore).

## Honest limits

- **One writer at a time.** SQLite lets any number of readers work at once, but only one write at a time for each database file. The writes Parletto makes are short, so this was not what limited any measurement here, but every write in the organization queues behind the one in progress.
- **One host.** The databases and local uploads live on one volume on one server. There is no failover: if the server is down, Parletto is down, and recovering means restoring the latest backup onto a new server. Don't put the volume on a network file system; SQLite's locking is not safe there.
- **No horizontal scaling.** You cannot run a second server against the same data, or put several behind a load balancer. Growing means a bigger server.

If your organization has well over a few hundred people, has many people posting at the same time all day, or needs the chat to stay up when one server fails, one SQLite container is the wrong fit. Use the hosted service at [app.parletto.com](https://app.parletto.com) instead. You can move an organization between the two later, see [Import a Parletto export](self-hosting.md#import-a-parletto-export). Since v0.1.3 the main database can be PostgreSQL ([Use PostgreSQL](../README.md#use-postgresql)), which lifts the one-writer limit for messages, but nothing on this page was measured with it. The cache, job queue and WebSocket databases stay in SQLite on the volume, so it is still one host with no failover and no second server.

## Measure your own install

`bin/rails parletto:doctor` (since v0.1.3) checks a running install, including free disk space and `PRAGMA integrity_check`. How long it takes is itself a rough measure of your database's size. See [Check your install](../README.md#check-your-install).

To see how your hardware compares with the table above, run the seed and the bench on the server. `script/perf_seed.rb` and `script/perf_bench.rb` are on `main` only (added after v0.1.2), so build the image from a checkout of `main` (`docker build -t parletto-perf .`). Then run it in a throwaway container, without your volume, so the seeded data never touches your install:

```bash
docker run --rm -e SECRET_KEY_BASE_DUMMY=1 -e DISABLE_SSL=true \
  -e DATABASE_URL=sqlite3:storage/perf.sqlite3 -e PERF_MESSAGES=500000 \
  parletto-perf bash -c 'bin/rails db:prepare && bin/rails runner script/perf_seed.rb && bin/rails runner script/perf_bench.rb'
```

It prints the bench as a Markdown table. Seeding 500k messages took about 4 minutes here, and 2M about 25 minutes and 3.7 GB of memory. `PERF_USERS` changes the number of people (try your own headcount), and `PERF_ONLY=search` times only the rows whose name contains that word. Both scripts refuse to run unless the database file has "perf" in its name. Running the bench more than about 10 times within 3 minutes trips the sign-in rate limit, and every row then shows `(HTTP 401)` with times around 1 ms. Wait 3 minutes and run it again.
