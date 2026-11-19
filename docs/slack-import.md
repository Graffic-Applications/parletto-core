# Import from Slack

**Not in v0.1.2.** `parletto:import:slack` is on `main` and ships in the next release.

Moves a Slack workspace's public channels into an existing Parletto organization: members, channels, messages, thread replies and reactions.

1. In Slack, a workspace admin exports the workspace (Workspace settings → Import/Export Data → Export) and downloads the zip.
2. Create the organization in Parletto first, and note its slug (in its URL and in Settings → Details).
3. Unzip the export where the server can read it. The folder holds `users.json`, `channels.json` and one folder per channel with `YYYY-MM-DD.json` files. With Docker, copy it into the container, for example `docker compose cp slack-export web:/tmp/slack-export`.
4. Try it first with `DRY_RUN=1`. It reads everything and prints the summary a real run would print, then saves nothing. Run it from the directory that holds `docker-compose.yml`:

```bash
docker compose exec -e DRY_RUN=1 web bin/rails "parletto:import:slack[acme,/tmp/slack-export]"
```

5. Then run it for real:

```bash
docker compose exec web bin/rails "parletto:import:slack[acme,/tmp/slack-export]"
```

The quotes matter in most shells because of the square brackets. Without Docker, run `bin/rails "parletto:import:slack[ORG_SLUG,/path/to/export]"` from the app directory, with `DRY_RUN=1` in front for a dry run.

## What it imports

- **People.** A Slack user with an email address becomes a member of the organization. An existing Parletto account with that email is reused. Otherwise an account is created with the Slack display name and a random password, and no email is sent. The command prints the accounts it created: invite them, or send each one a link from `bin/rails parletto:reset_password EMAIL=...`.
- **Deleted and deactivated people, and people without an email.** Each gets an archived account with their Slack name, so their messages still show who wrote them. An archived account is not a member of the organization, cannot sign in, gets no notifications and cannot be mentioned. A deleted Slack user's email is not used, so it never blocks a real account. Someone not in `users.json` (for example from another workspace through Slack Connect) gets an archived account too, when their messages carry their name. People who never posted or reacted get no account.
- **Bots.** Bot messages show under the bot's name, like messages from an incoming webhook. A bot message with no text of its own shows the text of its attachments.
- **Channels.** Only public channels. A channel whose name matches an existing one (ignoring case) is reused as it is. Otherwise it is created as a public channel with the Slack purpose as its description (cut to 250 characters), and archived if it was archived in Slack. Slack channel members who became members of the organization become channel members.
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
Channels: 2 created, 0 reused
Messages: 15 imported (3 of them thread replies), 0 reused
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
- **Channels: N created, N reused.** Reused channels matched an existing name.
- **Messages: N imported (N of them thread replies), N reused.** Reused messages were imported before, recognised by their channel and Slack timestamp, and left as they are.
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
- **Channel #name not imported: reason.** See below.

## Running it again

Running it again with the same export is safe. Messages already imported are recognised by their channel and Slack timestamp, and nothing is created twice. The summary counts them as reused. So you can rerun it after fixing a problem, or run it on a later export to add the newer messages. A newer reply goes into its thread when the parent was imported before.

Each channel is imported on its own, so a broken file stops only that channel: the command names it, goes on with the others and exits with status 1. A missing or unreadable `users.json` or `channels.json`, an unknown organization slug or a wrong path stops the command before anything is imported, also with status 1.

A large export takes a while. 10,000 messages in 50 channels took about 40 seconds on a laptop with SQLite, and about 3.5 minutes against PostgreSQL in Docker on the same laptop, where every query is a round trip. Running it again takes seconds. Start it in `tmux` or `screen` on a server, so a dropped SSH session doesn't stop it.
