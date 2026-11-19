# Import from Slack

**Since v0.1.3.** v0.1.2 and earlier don't have `parletto:import:slack`.

Moves a Slack workspace's public channels into an existing Parletto organization: members, channels, messages, thread replies and reactions.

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
- **Channels.** Only public channels. A channel an earlier run imported is found again by its Slack id, even if it was renamed in Parletto since. Otherwise a channel whose name matches an existing one (ignoring case) is reused as it is. Otherwise it is created as a public channel with the Slack purpose as its description (cut to 250 characters), and archived if it was archived in Slack. Slack channel members who became members of the organization become channel members.
- **Messages.** Each message keeps its Slack time. A message edited in Slack is marked edited, at the time of its last edit.
- **Threads.** Replies land in a thread on their parent message, in Slack time. A reply also sent to the channel shows in the channel too. If the export cut a thread's first message off (it is older than the export, or was deleted), its replies become channel messages that start with "Reply in a Slack thread whose first message is not in the export".
- **Formatting.** Slack formatting becomes Parletto formatting:
  - bold, italic, strikethrough, code and code blocks
  - quotes (`>` and `>>>`), and bulleted and numbered lists
  - links, line breaks, and `&amp;`, `&lt;` and `&gt;`
  - mentions of members as mentions
  - `#channel` references
  
  A mention of anyone else becomes their name as text (`@Dana Gone`), and an id Slack has no name for stays as it is (`@U0123`). `@here`, `@channel` and `@everyone` stay as text and notify nobody.
- **Files.** The export holds only links to files, behind a Slack sign-in, so files are not copied. Each file becomes a line in its message. A file uploaded to Slack becomes "📎 notes.pdf (not imported: Slack file)". A file linked from elsewhere (Google Drive and the like) becomes a link to it. A file Slack had already deleted or hidden becomes "📎 A file (not imported: deleted or hidden in Slack)". Download the files you need from Slack before the workspace closes.
- **Reactions.** Imported for the common emoji, by members and archived accounts. "+1" and "thumbsup" from the same person count once. Custom emoji and less common ones are skipped. Slack lists at most 50 people per reaction, so only those are imported.

Nobody is notified, and imported channels are marked read for everyone.

## Message types

Slack marks messages that are not plain posts with a `subtype`. This is what happens to each:

| Subtype | What happens | Counted as |
|---|---|---|
| none (a regular message) | imported | Messages |
| `thread_broadcast`, `reply_broadcast` | imported as a thread reply also sent to the channel | Messages |
| `bot_message` | imported under the bot's name | Messages |
| `me_message` | imported as a regular message | Messages |
| `file_share` | imported, with a line per file | Messages, and Files not imported |
| `tombstone`, `message_deleted`, or "This message was deleted." | skipped | Skipped deleted messages |
| `channel_join`, `channel_leave`, `group_join`, `group_leave` | skipped | Skipped joins and leaves |
| `channel_topic`, `channel_purpose`, `channel_name`, `channel_archive`, `channel_unarchive` | skipped. The current purpose becomes the description of a new channel. | Skipped topic, purpose, name and archive changes |
| `pinned_item`, `unpinned_item`, `channel_pin`, and pins on messages | skipped. The message itself is imported, unpinned. | Skipped pins |
| `reminder_add`, `reminder_delete` | skipped | Skipped reminders |
| `bookmark_added`, `bookmark_removed` | skipped | Skipped bookmarks |
| anything else (huddles, canvases, …) | skipped | Skipped other message types (subtype) |

Private channels, group DMs and DMs (`groups.json`, `mpims.json`, `dms.json`, only in some exports) are not imported.

## The summary

At the end the command prints a summary like this one. Lines with a count of 0 are left out:

```
Users: 1 created, 1 reused
Archived accounts (deleted in Slack or without an email, can't sign in): 3 created, 0 reused
Channels: 2 created, 0 already imported, 0 matched to an existing channel by name
Messages: 15 imported (3 of them thread replies), 0 already imported
Reactions: 3
Thread replies whose parent is not in the export (imported as channel messages with a note): 2
Files not imported (a line with the file name or link instead): 3
Messages by people not in users.json (posted by Slack import): 1
Skipped deleted messages: 2
Skipped joins and leaves: 1
Skipped topic, purpose, name and archive changes: 1
Skipped pins: 2
Skipped reminders: 1
Skipped bookmarks: 1
Skipped messages Parletto can't store (too long or invalid): 1
Skipped entries that are not messages: 1
Skipped reactions with an emoji Parletto has no mapping for: 1
Skipped reactions by bots or people not in users.json: 2
Skipped private channels and direct messages: 1
Skipped other message types (huddle_thread): 1
Created users (send them an invitation or a link from bin/rails parletto:reset_password EMAIL=...):
  Ben Slack <ben.slack@example.com>
```

What each line means:

- **Users: N created, N reused.** Members with an email: new accounts, and existing Parletto accounts matched by email.
- **Archived accounts (deleted in Slack or without an email, can't sign in): N created, N reused.** Reused are the ones an earlier run already made.
- **Channels: N created, N already imported, N matched to an existing channel by name.** Already imported channels were made by an earlier run, recognised by their Slack id. The others had the name of a channel that was there before.
- **Messages: N imported (N of them thread replies), N already imported.** Already imported messages were imported before, recognised by their channel and Slack timestamp, and left as they are.
- **Nothing new: everything in this export was imported before.** Printed when a run found nothing to add.
- **Reactions: N.** Reactions imported.
- **Thread replies whose parent is not in the export (imported as channel messages with a note).** See Threads above.
- **Files not imported (a line with the file name or link instead).** One per file. See Files above.
- **Messages by people not in users.json (posted by Slack import).** The message has a user id that is not in `users.json` and no name. It is posted by one "Slack import" account per organization, which is not a member and cannot sign in.
- **Skipped deleted messages, Skipped joins and leaves, Skipped topic, purpose, name and archive changes, Skipped pins, Skipped reminders, Skipped bookmarks, Skipped other message types (subtype).** See the table above.
- **Skipped messages with no text.** Nothing to show: no text, attachments or files.
- **Skipped messages Parletto can't store (too long or invalid).** Longer than a Parletto message can be, for example.
- **Skipped entries that are not messages.** An entry in a day file that is not a message, or has no timestamp.
- **Skipped reactions with an emoji Parletto has no mapping for.** Custom and less common emoji, one per person.
- **Skipped reactions by bots or people not in users.json.**
- **Skipped private channels and direct messages.** The entries in `groups.json`, `mpims.json` and `dms.json`.
- **Skipped day files that are empty or not valid JSON (each is named below)**, and a line **Day file name/YYYY-MM-DD.json skipped: reason** for each. See [Problems with the export](#problems-with-the-export).
- **Files with text that is not valid UTF-8 (unreadable characters replaced with �).** Slack always writes UTF-8, so the file was changed since. What can be read is imported.
- **Skipped channels deleted in Slack.** Channels some older exports list as deleted.
- **Skipped entries in users.json or channels.json with no id or name.** Also a channel whose name is a path (with a `/`), which Slack never makes.
- **Channels with no folder of messages in the export (no messages imported).** The channel is created, with no messages. Slack leaves the folder out when a channel has none.
- **Folders not listed in channels.json (not imported).** The folders of private conversations listed in `groups.json`, `mpims.json` or `dms.json` are not counted.
- **Channel #name not imported: reason.** A channel Parletto could not create, a name it does not take for example. Nothing of that channel is imported, the rest is, and the command exits with status 1.

## Running it again

Running it again with the same export is safe. Channels already imported are recognised by their Slack id, messages by their channel and Slack timestamp, people by their email and archived accounts by their Slack id, and nothing is created twice. The summary counts them as already imported. So you can rerun it after fixing a problem, or run it on a later export to add the newer messages. A newer reply goes into its thread when the parent was imported before.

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

The import runs in one database transaction. If it stops on an unexpected error midway, it says so and nothing is saved: no people, channels or messages, not even those of the channels done before the error. Files are never copied, so nothing is left on disk either: a zip is unzipped into a temporary folder that is removed at the end, whatever happens.

With SQLite, the transaction holds the database's write lock until the import ends, so people writing in Parletto meanwhile wait, and may see an error if a large import takes long. Import a large export at a quiet time, after a dry run.

A large export takes a while. 10,000 messages in 50 channels took about 40 seconds on a laptop with SQLite, and about 3.5 minutes against PostgreSQL in Docker on the same laptop, where every query is a round trip. Running it again takes seconds. Start it in `tmux` or `screen` on a server, so a dropped SSH session doesn't stop it.
