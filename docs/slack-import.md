# Import from Slack

**Since v0.1.3.** v0.1.2 and earlier don't have `parletto:import:slack`.

Moves a Slack workspace's public and private channels, DMs and group DMs into an existing Parletto organization: members, channels, messages, thread replies, reactions and pins.

1. In Slack, a workspace admin exports the workspace (Workspace settings → Import/Export Data → Export) and downloads the zip.
2. Create the organization in Parletto first, and note its slug (in its URL and in Settings → Details).
3. Put the zip where the server can read it. With Docker, copy it into the container, for example `docker compose cp slack-export.zip web:/tmp/slack-export.zip`. The unzipped folder works too (it holds `users.json`, `channels.json` and one folder per channel with `YYYY-MM-DD.json` files). That is the way to import a zip of more than 2 GB unzipped, see [Problems with the export](#problems-with-the-export).
4. Try it first with `DRY_RUN=1`. It reads everything and prints the summary a real run would print, then saves nothing. Run it from the directory that holds `docker-compose.yml`:

```bash
docker compose exec -e DRY_RUN=1 web bin/rails "parletto:import:slack[acme,/tmp/slack-export.zip]"
```

5. Then run it for real:

```bash
docker compose exec web bin/rails "parletto:import:slack[acme,/tmp/slack-export.zip]"
```

The quotes matter in most shells because of the square brackets. Without Docker, run `bin/rails "parletto:import:slack[ORG_SLUG,/path/to/export.zip]"` from the app directory, with `DRY_RUN=1` in front for a dry run.

## What it imports

- **People.** A Slack user with an email address becomes a member of the organization. An existing Parletto account with that email is reused. Otherwise an account is created with the Slack display name and a random password, and no email is sent. The command prints the accounts it created: invite them, or send each one a link from `bin/rails parletto:reset_password EMAIL=...`.
- **Deleted and deactivated people, and people without an email.** Each gets an archived account with their Slack name, so their messages still show who wrote them. An archived account is not a member of the organization, cannot sign in, gets no notifications and cannot be mentioned. A deleted Slack user's email is not used, so it never blocks a real account. Someone not in `users.json` (for example from another workspace through Slack Connect) gets an archived account too, when their messages carry their name. People who never posted or reacted get no account.
- **Bots.** Bot messages show under the bot's name, like messages from an incoming webhook. A bot message with no text of its own shows the text of its attachments.
- **Channels.** The public channels in `channels.json`. A channel an earlier run imported is found again by its Slack id, even if it was renamed in Parletto since. Otherwise a channel whose name matches an existing one (ignoring case) is reused as it is. Otherwise it is created as a public channel with the Slack purpose as its description (or the topic, when it has no purpose; cut to 250 characters), and archived if it was archived in Slack (`is_archived`). An archived channel is read-only and left out of the sidebar, as any archived channel is, and can be unarchived. The export doesn't say when it was archived, so (**since v0.1.25**) it is archived as of its last message, or of its creation in Slack when the export has no messages for it; before, as of the import. Running the import again never archives or unarchives a channel that already exists, nor changes when it was archived. Slack channel members who became members of the organization become channel members.
- **Private channels** (`groups.json`, **since v0.1.24**). Only in the exports that have them: Slack includes private channels when a workspace owner exports all conversations, on a plan that allows it. Each one becomes a private channel, with the same name, description and archived state as a public one would get. Its members are only those of its Slack members who became members of the organization, so nobody else can see it, find it in the channel browser or read its messages. Its Slack creator, when a member, is its creator in Parletto and can add people to it. A private channel an earlier run imported is found again by its Slack id. Otherwise an existing private channel with its name (ignoring case) is reused, and its Slack members are added to it. A public channel with its name is never used, since that would show the private messages to everyone: the private channel is created as `name-private` instead (`name-private-2` and so on if that is taken too). A private channel with nobody who became a member (only deleted users, say) is skipped, since nobody could open it. Its messages, threads and reactions come over as in channels. Older exports also list group DMs in `groups.json` (`is_mpim`): those are imported as group DMs, once even when `mpims.json` lists them too.
- **DMs and group DMs** (`dms.json` and `mpims.json`, **since v0.1.23**). Only in the exports that have them: Slack includes DMs only when a workspace owner exports all conversations, on a plan that allows it. A DM or group DM whose people all became members of the organization goes onto their DM with exactly those people, the one they already have or a new one. A DM someone had with themselves goes onto their own DM with themselves. A DM or group DM with anyone else in it (a deleted Slack user, a bot, someone without an email or not in `users.json`) is skipped, since they can't be in a Parletto DM, and so is one the export has no messages for. Its messages, threads and reactions come over as in channels.
- **Messages.** Each message keeps its Slack time. A message edited in Slack (its `edited` field) shows "(edited)" as it did in Slack, edited at the time of its last edit. The export has only the last version, so it has no edit history in Parletto.
- **Threads.** Replies land in a thread on their parent message, in Slack time. A reply also sent to the channel shows in the channel too. If the export cut a thread's first message off (it is older than the export, or was deleted), its replies become channel messages that start with "Reply in a Slack thread whose first message is not in the export".
- **Formatting.** Slack formatting becomes Parletto formatting:
  - bold, italic, strikethrough, code and code blocks
  - quotes (`>` and `>>>`), and bulleted and numbered lists
  - links, line breaks, and `&amp;`, `&lt;` and `&gt;`
  - mentions of members as mentions
  - `#channel` references
  
  A mention of anyone else becomes their name as text (`@Dana Gone`), and an id Slack has no name for stays as it is (`@U0123`). `@here`, `@channel` and `@everyone` stay as text and notify nobody.
- **Files.** The export holds only links to files, behind a Slack sign-in, so by default files are not copied. Each file becomes a line in its message. A file uploaded to Slack becomes "📎 notes.pdf (not imported: Slack file)". A file linked from elsewhere (Google Drive and the like) becomes a link to it. A file Slack had already deleted or hidden becomes "📎 A file (not imported: deleted or hidden in Slack)". To copy the uploaded files into Parletto, run the import with `SLACK_IMPORT_FILES=1` (**since v0.1.26**), see [Copying files](#copying-files). Otherwise, download the files you need from Slack before the workspace closes.
- **Reactions.** Imported for the common emoji, by members and archived accounts. "+1" and "thumbsup" from the same person count once. A reaction with one of the workspace's custom emoji (**since v0.1.25**) comes over as the organization's custom emoji with the same name, ignoring case and Slack's skin tone suffix. The export has no emoji images, so to keep those reactions, add your Slack custom emoji in Organization Settings with the same names before you import. Other custom emoji and less common ones are skipped. Slack lists at most 50 people per reaction, so only those are imported.
- **Pins** (**since v0.1.25**). A message pinned in Slack (its `pinned_to` names its channel, private channel or DM) is pinned in Parletto too, in the conversation it is imported into, thread replies included. The export doesn't say who pinned it or when, so it shows as pinned by its author when they are a member of the channel, otherwise by the "Slack import" account, at the time of the message. Pins are added only with the messages they are on, so an import run before v0.1.25 doesn't get them on a second run, and a message someone unpinned in Parletto since is not pinned again. Parletto has no limit on pins in a channel.

## Copying files

**Since v0.1.26.** With `SLACK_IMPORT_FILES=1`, the import downloads each file uploaded to Slack and attaches it to its message, as if it had been uploaded in Parletto, with its name and type. Without it, nothing is downloaded and files stay a line, as above.

```bash
docker compose exec -e SLACK_IMPORT_FILES=1 -e SLACK_TOKEN=xoxb-... web bin/rails "parletto:import:slack[acme,/tmp/slack-export.zip]"
```

- **Where from.** Each file's `url_private_download` in the export, or its `url_private`. Some exports put a token in those links (`?t=...`), and then nothing else is needed. For the others, set `SLACK_TOKEN` to a Slack token of the workspace with the `files:read` scope: a bot token (`xoxb-`) of a Slack app you install in the workspace, or a user token (`xoxp-`). It is sent only to Slack (`slack.com` hosts, redirects included) and only for links without a token of their own, and it is never logged or printed. Do it before the Slack workspace closes: once it is gone, so are its files.
- **Limits.** A file larger than Parletto's upload limit (50 MB) is not copied; when the export gives its size, it isn't even downloaded. The server's upload policy is asked as for any upload (a hosted Parletto may limit storage by plan). Each download has bounded timeouts (10 seconds to connect, 30 seconds without data, 5 minutes in all) and goes to a temporary file, never into memory.
- **What isn't copied.** A file that can't be copied keeps its line, with the reason: "📎 notes.pdf (not imported: Slack file, no access)". The reasons are:
  - (not imported: Slack file, no access): Slack answered 401 or 403, or its sign-in page. Set `SLACK_TOKEN`, or check its `files:read` scope.
  - (not imported: Slack file, not found): Slack answered 404; the file was deleted since the export.
  - (not imported: Slack file, too large): over the upload limit.
  - (not imported: Slack file, refused by the upload policy): the server's upload policy said no, for example the organization's storage is full.
  - (not imported: Slack file, timed out): Slack took too long.
  - (not imported: Slack file, download failed): another error from Slack or the network.
  - (not imported: Slack file, no download link): the export has no `https` link for it.

  They are counted in the summary under **Files not copied**. Files linked from elsewhere, and files deleted or hidden in Slack, are as above.
- **Running it again.** Each copied file remembers its Slack file id, so a file is never copied twice. A run with `SLACK_IMPORT_FILES=1` also copies the files of messages an earlier run imported without them, or failed to copy (say, before you set `SLACK_TOKEN`): each takes the place of its line. Messages are not otherwise changed.
- **A dry run** downloads nothing. Its summary counts the files a real run would try to copy, under **Files to copy (a dry run downloads nothing)**.
- **While it runs.** Files are downloaded between the import's writes, never during one, so a slow download doesn't hold anyone up. A message with files is saved right after its files are downloaded. The import takes longer by the time the downloads take.

Nobody is notified (pins included: nobody gets a "pinned a message" line or a live update), and imported channels, private channels and DMs are marked read for everyone.

## Message types

Slack marks messages that are not plain posts with a `subtype`. This is what happens to each:

| Subtype | What happens | Counted as |
|---|---|---|
| none (a regular message) | imported | Messages |
| `thread_broadcast`, `reply_broadcast` | imported as a thread reply also sent to the channel | Messages |
| `bot_message` | imported under the bot's name | Messages |
| `me_message` | imported as a regular message | Messages |
| `file_share` | imported, with a line per file (or the files themselves, see [Copying files](#copying-files)) | Messages, and Files not imported (or Files copied) |
| `tombstone`, `message_deleted`, or "This message was deleted." | skipped | Skipped deleted messages |
| `channel_join`, `channel_leave`, `group_join`, `group_leave` | skipped | Skipped joins and leaves |
| `channel_topic`, `channel_purpose`, `channel_name`, `channel_archive`, `channel_unarchive` | skipped. The current purpose (or topic) becomes the description of a new channel. | Skipped topic, purpose, name and archive changes |
| `pinned_item`, `unpinned_item`, `channel_pin` | skipped. A pinned message is pinned from its own `pinned_to`, see Pins above. | Skipped pins |
| `reminder_add`, `reminder_delete` | skipped | Skipped reminders |
| `bookmark_added`, `bookmark_removed` | skipped | Skipped bookmarks |
| anything else (huddles, canvases, …) | skipped | Skipped other message types (subtype) |

## The summary

At the end the command prints a summary like this one. Lines with a count of 0 are left out:

```
Users: 1 created, 1 reused
Archived accounts (deleted in Slack or without an email, can't sign in): 3 created, 0 reused
Channels: 2 created, 0 already imported, 0 matched to an existing channel by name
Private channels: 1 created, 0 already imported, 0 matched to an existing private channel by name
DMs and group DMs: 3 created, 0 already there
Messages: 15 imported (3 of them thread replies), 0 already imported
Reactions: 3
Pins: 1
Files copied: 1, 0 already copied
Files not copied (a line with the file name and the reason instead): 2 (1 no access, 1 too large)
Thread replies whose parent is not in the export (imported as channel messages with a note): 2
Files not imported (a line with the file name or link instead): 3
Messages by people not in users.json (posted by Slack import): 1
Skipped deleted messages: 2
Skipped joins and leaves: 1
Skipped topic, purpose, name and archive changes: 1
Skipped pins: 1
Skipped reminders: 1
Skipped bookmarks: 1
Skipped messages Parletto can't store (too long or invalid): 1
Skipped entries that are not messages: 1
Skipped reactions with an emoji Parletto has no mapping for: 1
Skipped reactions by bots or people not in users.json: 2
Skipped private channels with nobody who became a member: 1
Skipped DMs and group DMs with someone who is not a member (deleted, a bot, no email or not in users.json): 1
Skipped other message types (huddle_thread): 1
Created users (send them an invitation or a link from bin/rails parletto:reset_password EMAIL=...):
  Ben Slack <ben.slack@example.com>
```

What each line means:

- **Users: N created, N reused.** Members with an email: new accounts, and existing Parletto accounts matched by email.
- **Archived accounts (deleted in Slack or without an email, can't sign in): N created, N reused.** Reused are the ones an earlier run already made.
- **Channels: N created, N already imported, N matched to an existing channel by name.** Already imported channels were made by an earlier run, recognised by their Slack id. The others had the name of a channel that was there before.
- **Private channels: N created, N already imported, N matched to an existing private channel by name.** As for channels; matched are existing private channels only. Printed when the export has private channels that were imported.
- **DMs and group DMs: N created, N already there.** Already there are DMs the same people had before, made by an earlier run or in Parletto. Printed when the export has DMs.
- **Messages: N imported (N of them thread replies), N already imported.** Already imported messages were imported before, recognised by their channel and Slack timestamp, and left as they are.
- **Nothing new: everything in this export was imported before.** Printed when a run found nothing to add.
- **Reactions: N.** Reactions imported.
- **Pins: N.** Messages pinned, see Pins above.
- **Files copied: N, N already copied.** With `SLACK_IMPORT_FILES=1`: files copied into their messages, and files an earlier run copied. See [Copying files](#copying-files).
- **Files to copy (a dry run downloads nothing): N.** The same, in a dry run with `SLACK_IMPORT_FILES=1`.
- **Files not copied (a line with the file name and the reason instead): N (N no access, ...).** With `SLACK_IMPORT_FILES=1`: files that could not be copied, by reason. See [Copying files](#copying-files).
- **Thread replies whose parent is not in the export (imported as channel messages with a note).** See Threads above.
- **Files not imported (a line with the file name or link instead).** One per file. See Files above. With `SLACK_IMPORT_FILES=1`, only files linked from elsewhere, deleted or hidden in Slack, or without an id in the export.
- **Messages by people not in users.json (posted by Slack import).** The message has a user id that is not in `users.json` and no name. It is posted by one "Slack import" account per organization, which is not a member and cannot sign in.
- **Skipped deleted messages, Skipped joins and leaves, Skipped topic, purpose, name and archive changes, Skipped pins, Skipped reminders, Skipped bookmarks, Skipped other message types (subtype).** See the table above. Skipped pins also counts pinned messages that could not be pinned: the message itself was skipped (no text, or one Parletto can't store), or its `pinned_to` names another conversation.
- **Skipped messages with no text.** Nothing to show: no text, attachments or files.
- **Skipped messages Parletto can't store (too long or invalid).** Longer than a Parletto message can be, for example.
- **Skipped entries that are not messages.** An entry in a day file that is not a message, or has no timestamp.
- **Skipped reactions with an emoji Parletto has no mapping for.** Custom emoji the organization has no emoji with the same name for, and less common emoji, one per person.
- **Skipped reactions by bots or people not in users.json.**
- **Private channels renamed with -private (a public channel has their name).** See Private channels above.
- **Skipped private channels with nobody who became a member.** See Private channels above.
- **Skipped DMs and group DMs with someone who is not a member (deleted, a bot, no email or not in users.json).** See DMs and group DMs above.
- **Skipped DMs and group DMs with no folder of messages in the export.** Slack lists every DM, also the ones with no messages. No empty DM is made.
- **File groups.json skipped: reason**, or dms.json or mpims.json: the file is empty, not valid JSON or not a list. Its private channels or DMs are not imported, the rest is.
- **Skipped day files that are empty or not valid JSON (each is named below)**, and a line **Day file name/YYYY-MM-DD.json skipped: reason** for each. See [Problems with the export](#problems-with-the-export).
- **Files with text that is not valid UTF-8 (unreadable characters replaced with �).** Slack always writes UTF-8, so the file was changed since. What can be read is imported.
- **Skipped channels deleted in Slack.** Channels and private channels some older exports list as deleted.
- **Skipped entries in users.json, channels.json, groups.json, dms.json or mpims.json with no id or name.** Also a channel or private channel whose name is a path (with a `/`), which Slack never makes.
- **Channels with no folder of messages in the export (no messages imported).** The channel is created, with no messages. Slack leaves the folder out when a channel has none.
- **Folders not listed in channels.json (not imported).** The folders of private channels, DMs and group DMs listed in `groups.json`, `dms.json` or `mpims.json` are not counted.
- **Channel #name not imported: reason.** A channel Parletto could not create, a name it does not take for example. Nothing of that channel is imported, the rest is, and the command exits with status 1.
- **Private channel #name not imported: reason**, **The DM between Olive and Ben not imported: reason**, and the same for a group DM or a self-DM, as for channels. A private channel or DM can stop partway as a channel can, too.
- **Channel #name stopped partway, with N of its messages saved: reason. Run the import again to add the rest.** See [If the import stops midway](#if-the-import-stops-midway). The command exits with status 1.

## Running it again

Running it again with the same export is safe. Channels and private channels already imported are recognised by their Slack id, DMs by their people, messages by their channel and Slack timestamp, people by their email and archived accounts by their Slack id, and nothing is created twice, pins and copied files included. The summary counts them as already imported. So you can rerun it after fixing a problem, or run it on a later export to add the newer messages. A newer reply goes into its thread when the parent was imported before.

## Problems with the export

Some problems make the whole export unusable. The command then says what is wrong, imports nothing and exits with status 1:

- the path does not exist, or is a file that is not a zip
- the zip is damaged or incomplete, usually a download that did not finish: download it again
- the zip holds a file that would be written outside the folder it is unzipped to (a name with `../` or starting with `/`, or a link). Slack never makes such a zip.
- the zip is more than 2 GB once unzipped. The limit stops a zip that unpacks to far more than it looks. For a bigger export, unzip it yourself and pass the folder, or raise the limit with `SLACK_IMPORT_MAX_MB` (for example `docker compose exec -e SLACK_IMPORT_MAX_MB=8000 web ...`).
- it is a Discord or Mattermost export, or has no `users.json` and no `channels.json`
- `users.json` or `channels.json` is missing, empty, not valid JSON or not a list, or lists no users or no channels
- an unknown organization slug

A zip that puts everything in one folder (as when the export folder was zipped again) is fine, and so are the `__MACOSX` and `.DS_Store` files a Mac adds.

A problem with one part of the export skips that part, and the summary counts it. A day file that is empty or not valid JSON is skipped and named, for example `Day file general/2024-03-02.json skipped: not valid JSON (...)`, and the rest of its channel is imported. Fix the file and run the import again to add its messages. Entries that are not messages, fields of the wrong kind, people not in `users.json`, reactions by unknown people and messages Parletto can't store are counted as described above. A byte order mark, or a file in UTF-16, is read as Slack meant it.

## If the import stops midway

The import saves as it goes, a fraction of a second of work at a time, so that people can keep chatting while it runs (see [Large exports](#large-exports)). Each message is saved whole, together with its reactions, mentions and thread. If the import stops on an unexpected error midway, it says so, prints the summary of what it saved before the error (with the accounts it created), and exits with status 1:

```
The import stopped in #design on an unexpected error: ... What it imported before the error is saved, as the summary shows. Run it again to import the rest: nothing is imported twice.
```

Fix the problem and run the same command again. It finds what was saved by its Slack ids and adds the rest, as in [Running it again](#running-it-again). The result is the same as one run that never stopped. An import that is killed (the server restarts, say) ends up the same way: run it again. An error before anything is saved, while it reads the export for example, says "and nothing was saved".

A channel Parletto can't create is left out, with a line **Channel #name not imported: reason**, and the rest is imported. A channel that fails after some of its messages are saved keeps them, read for everyone, with a line **Channel #name stopped partway, with N of its messages saved: reason. Run the import again to add the rest.** Both exit with status 1.

Nothing is left on disk but the files copied into messages that were saved (`SLACK_IMPORT_FILES=1`): a file copied for a message that is then not saved is deleted again (or, if the import is killed in between, a day later, as an upload nobody sent). A zip is unzipped into a temporary folder that is removed at the end, whatever happens. The same goes for the copy of the database a dry run makes with SQLite.

## Large exports

These numbers come from `script/slack_import_bench.rb`, on a laptop. It imports a made-up export of 50,000 messages (20 channels, 50 people, with threads, reactions, mentions and files), and meanwhile posts a message and reads the channel through the API, over and over, from another process:

| | Import time | Peak memory | Longest write | Sends while it runs |
|---|---|---|---|---|
| SQLite | 3.4 minutes | 244 MB | 0.33 s | 1,680 sent: half within 0.1 s, 95% within 0.3 s, the slowest 0.6 s. No errors. |
| PostgreSQL, 10,000 messages | 1.5 minutes | 226 MB | 0.7 s | 1,395 sent: half within 0.05 s, the slowest 0.15 s. No errors. |

Reading Parletto is never held up. PostgreSQL lets others write while a transaction is open, so there sending is barely slower during an import.

So a large import can run while people chat. Sending is a little slower while it runs, by a tenth of a second or so. It needs about 250 MB of memory on top of Parletto's own, whatever the size of the export. Each new archived account (a deleted Slack user, say) adds a quarter of a second to the write that creates it.

Two things to keep in mind:

- **A dry run** (`DRY_RUN=1`) holds nobody up either. With SQLite it first copies the database into a temporary folder (which takes a few seconds and doesn't stop anyone writing), runs on the copy, and deletes it at the end. So it needs free disk space for one more copy of the database, on top of the unzipped export. On the 50,000-message export: 9,257 sends while it ran, half within 0.01 s, the slowest 0.12 s, no errors. With PostgreSQL it runs in one transaction that is rolled back, and others keep writing. A dry run takes as long as the import and needs as much memory: on the 50,000-message export, 242 MB with SQLite and 219 MB with PostgreSQL (1.8 GB before PCORE-516).
- **Two imports at once** no longer wait for each other, and could both try to create the same channel or message. Run one at a time.

A large export takes a while: 50,000 messages took about 3.5 minutes with SQLite. Against PostgreSQL in Docker on the same laptop, every query is a round trip: 10,000 messages took 1.5 minutes. Running it again takes seconds. Start it in `tmux` or `screen` on a server, so that a dropped SSH session doesn't stop it. If one does, run it again.
