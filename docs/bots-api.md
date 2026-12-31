# Bot API

**Since v0.1.3.** v0.1.2 and earlier have no bot tokens.

A bot is a token that scripts, CI jobs and chat bots use to read and post through Parletto's JSON API, `/api/v1`. It posts as its own user, with its name, its avatar and a BOT badge. It works only in the channels it is added to or [joins](#join-a-channel) and in DMs people open with it.

The rule is: in a channel, a bot can do what a member of that channel can do, as its own user, and nothing that takes an organization owner or a person's account settings. So it can:

- **Read and follow** its channels, messages, threads, edits and files, in one channel or through its [event feed](#polling-all-of-the-bots-channels-at-once): [Endpoints](#endpoints), [Following your channels](#following-your-channels).
- **Post** messages and [thread replies](#reply-in-a-thread), [react](#react-to-a-message), [forward](#forward-a-message), and [edit or delete its own messages](#edit-or-delete-a-message): [Post a message](#post-a-message).
- **Work with the channel**: [pin](#pin-a-message), [bookmark](#bookmarks), [create polls](#create-a-poll) and [vote](#vote-in-a-poll), [set the description](#set-a-channels-description), and write [documents](#documents) under its Docs tab and answer [comments on them](#comments-on-documents).
- **Keep its own lists**: [schedule messages](#schedule-a-message) and send them now, [save messages](#save-a-message) and [set reminders](#set-a-reminder).
- **Catch up**: [its mentions](#list-the-bots-mentions), [its threads](#threads-you-are-in) and how many have new replies, [all its unreads](#unreads-in-all-of-the-bots-channels), [mark everything read](#mark-everything-read), [mark a message unread](#mark-a-message-unread), and [search one channel](#search-a-channel) or [all of them](#search-all-of-the-bots-channels).
- **Choose its channels**: [find](#find-a-channel-to-join), [join](#join-a-channel) and [leave](#leave-a-channel) public channels, and [create](#create-a-channel) public or private ones with their members.
- **Arrange its own sidebar**: [mute a channel or set its notification level](#mute-a-channel), [star it](#star-a-channel), and [file it under its own sections](#file-a-channel-under-a-section), which it creates, renames, moves, collapses and deletes.
- **Look things up and listen**: [a channel's members](#list-a-channels-members), [the People directory](#list-the-organizations-people), [user groups](#list-the-organizations-user-groups), [custom emoji](#custom-emoji), and [its own notification keywords](#watch-for-keywords).

[Member action → bot endpoint](#member-action--bot-endpoint) maps each of these to its endpoint, and [What a bot can't do](#what-a-bot-cant-do) lists what stays people-only.

Upgrading a server that bots use? See [Breaking changes and upgrade notes](#breaking-changes-and-upgrade-notes) for what a bot must change.

If you only need to post one-way notifications into one channel, an [incoming webhook](integrations.md#incoming-webhooks) is simpler: one URL, no headers, Slack-compatible payloads.

## Member action → bot endpoint

One row per key of `Api::V1::BaseController::BOT_ACTIONS`, with its actions as they are listed there, so this table and the constant can be compared line by line. Apart from the first three, which are the bot's own, each endpoint is the one people's browsers use. Every `GET` counts as a [read](#rate-limits) and every `POST`, `PATCH` and `DELETE` as a write.

| `BOT_ACTIONS` key | Actions | Member action → bot endpoint |
|---|---|---|
| `api/v1/bot` | `show` | [Who the bot is](#who-the-bot-is): `GET /api/v1/bot` |
| `api/v1/bot_events` | `index` | [Hear all its channels and DMs](#polling-all-of-the-bots-channels-at-once): `GET /api/v1/bot/events` |
| `api/v1/bot_commands` | `index update destroy` | [Its slash commands](#slash-commands): `GET` and `PUT /api/v1/bot/commands`, `DELETE /api/v1/bot/commands/:name` |
| `api/v1/channels` | `index show members create join leave update toggle_mute notification_level star sidebar_section search` | [List its channels](#list-the-bots-channels): `GET /api/v1/channels`; [create one](#create-a-channel): `POST /api/v1/channels`; [read one](#read-one-channel): `GET /api/v1/channels/:id`; [members](#list-a-channels-members): `GET …/:id/members`; [join](#join-a-channel): `POST …/:id/join`; [leave](#leave-a-channel): `DELETE …/:id/leave`; [set the description](#set-a-channels-description): `PATCH …/:id`; [mute and notification level](#mute-a-channel): `PATCH …/:id/toggle_mute`, `PATCH …/:id/notification_level`; [star](#star-a-channel): `PATCH …/:id/star`; [file under a section](#file-a-channel-under-a-section): `PATCH …/:id/sidebar_section`; [browse public channels](#find-a-channel-to-join): `GET /api/v1/channels/search` |
| `api/v1/messages` | `index search show thread create update destroy replies reactions destroy_reaction attachment edit_history mark_read mark_unread toggle_thread_mute` | Under `/api/v1/channels/:channel_id/messages`: [read](#read-messages): `GET`; [search](#search-a-channel): `GET /search`; [one message](#read-one-message): `GET /:id`; [a thread](#read-a-thread): `GET /:id/thread`; [post](#post-a-message): `POST`; [edit and delete its own](#edit-or-delete-a-message): `PATCH /:id`, `DELETE /:id`; [reply](#reply-in-a-thread): `POST /:id/replies`; [react](#react-to-a-message): `POST /:id/reactions`, `DELETE /:id/reactions/:emoji`; [download a file](#attaching-files): `GET /:id/attachments/:attachment_id`; [edit history](#edit-history): `GET /:id/edit_history`; [mark a thread read and mute it](#threads-you-are-in): `POST /:id/mark_read`, `PATCH /:id/thread/mute`; [mark unread](#mark-a-message-unread): `POST /:id/mark_unread`; [buttons](#buttons) under its own messages: `buttons` on `POST`, `POST /:id/replies` and `PATCH /:id` (clicking a button is for people only) |
| `api/v1/pins` | `index create destroy` | [Pin, unpin and list pins](#pin-a-message): `POST /api/v1/channels/:channel_id/pins`, `DELETE …/pins/:message_id`, `GET …/pins` |
| `api/v1/channel_bookmarks` | `index create update destroy` | [Bookmarks](#bookmarks): `GET` and `POST /api/v1/channels/:channel_id/bookmarks`, `PATCH` and `DELETE …/bookmarks/:id` |
| `api/v1/channel_canvases` | `show update revisions revision` | [Canvas](#canvas) (legacy: the channel's first document): `GET` and `PUT /api/v1/channels/:channel_id/canvas`, `GET …/canvas/revisions`, `GET …/canvas/revisions/:revision_id` |
| `api/v1/channel_documents` | `index show create update destroy revisions revision` | [Documents](#documents) under the Docs tab: `GET` and `POST /api/v1/channels/:channel_id/documents`, `GET`, `PUT` and `DELETE …/documents/:id`, `GET …/documents/:id/revisions`, `GET …/documents/:id/revisions/:revision_id` |
| `api/v1/document_comments` | `index create replies update` | [Comments on documents](#comments-on-documents): `GET` and `POST /api/v1/channels/:channel_id/documents/:document_id/comments`, reply: `POST …/comments/:thread_id/replies`, resolve and reopen: `PATCH …/comments/:thread_id` (deleting a comment is for people only) |
| `api/v1/message_forwards` | `create` | [Forward](#forward-a-message): `POST /api/v1/messages/:message_id/forward` |
| `api/v1/polls` | `create vote` | [Create a poll](#create-a-poll): `POST /api/v1/channels/:channel_id/polls`; [vote](#vote-in-a-poll): `POST …/polls/:poll_id/vote` |
| `api/v1/custom_emojis` | `index` | [List custom emoji](#custom-emoji): `GET /api/v1/custom_emojis` |
| `api/v1/people` | `index` | [People directory](#list-the-organizations-people): `GET /api/v1/people` |
| `api/v1/user_groups` | `index` | [List user groups](#list-the-organizations-user-groups): `GET /api/v1/user_groups` |
| `api/v1/mentions` | `index` | [Mentions page](#list-the-bots-mentions): `GET /api/v1/mentions` |
| `api/v1/threads` | `index unread` | [Threads page](#threads-you-are-in): `GET /api/v1/threads`; its bold sidebar link: `GET /api/v1/threads/unread` |
| `api/v1/message_search` | `index` | [Search everywhere](#search-all-of-the-bots-channels): `GET /api/v1/messages/search` |
| `api/v1/sent_messages` | `index` | [Its own messages](#the-bots-own-messages) (the Drafts page's Sent tab): `GET /api/v1/messages/sent` |
| `api/v1/unreads` | `index` | [All unreads](#unreads-in-all-of-the-bots-channels): `GET /api/v1/unreads` |
| `api/v1/organizations` | `mark_all_read` | [Mark all read](#mark-everything-read): `POST /api/v1/organizations/:id/mark_all_read` |
| `api/v1/scheduled_messages` | `index create update destroy send_now` | [Send later](#schedule-a-message): `GET` and `POST /api/v1/channels/:channel_id/scheduled_messages`, every channel's: `GET /api/v1/scheduled_messages`, `PATCH` and `DELETE /api/v1/scheduled_messages/:id`, send now: `POST …/:id/send_now` |
| `api/v1/saved_messages` | `index create update destroy` | [Save and unsave](#save-a-message): `POST` and `DELETE /api/v1/messages/:message_id/save`; mark completed: `PATCH /api/v1/messages/:message_id/save`; Saved list: `GET /api/v1/saved_messages` |
| `api/v1/message_reminders` | `index create destroy` | [Remind me](#set-a-reminder): `POST /api/v1/messages/:message_id/reminders`, `GET /api/v1/message_reminders`, `DELETE /api/v1/message_reminders/:id` |
| `api/v1/sidebar_sections` | `index create update destroy` | [Its sidebar sections](#file-a-channel-under-a-section): `GET` and `POST /api/v1/sidebar_sections`, `PATCH` and `DELETE /api/v1/sidebar_sections/:id` |
| `api/v1/notification_keywords` | `index create destroy` | [Its keywords](#watch-for-keywords): `GET` and `POST /api/v1/notification_keywords`, `DELETE …/:id` |
| `api/v1/blocks` | `index create destroy` | [Block and unblock](#block-or-report-someone): `GET` and `POST /api/v1/blocks`, `DELETE /api/v1/blocks/:user_id` |
| `api/v1/content_reports` | `create` | [Report a message or a person](#block-or-report-someone): `POST /api/v1/reports` |
| `api/v1/not_found` | `show` | Not a member action: any unknown `/api/v1` path is a JSON `404`, not a `403` (see [Errors](#errors)) |

These `POST`s take an [`Idempotency-Key`](#retries): posting, replying, reacting, forwarding, pinning, creating a poll and voting, scheduling a message, saving one, setting a reminder, creating a sidebar section, adding a keyword, creating a document, and commenting on one or replying to a comment. Anything not in the table is a `403` for a bot (see [What a bot can't do](#what-a-bot-cant-do)).

## Create a bot

Only organization owners manage bots.

1. Open Settings → Integrations → "Webhooks and bots". The "Bots" section is below "Incoming webhooks".
2. Click "New bot", give it a name (2 to 50 characters) and, if you like, an avatar image (up to 5 MB), then "Create bot".
3. The token is shown once, with Copy. Copy it then: only a digest of it is stored, so nobody can show it again. It starts with `pbot_`. The list shows only its first characters (such as `pbot_HHXtQG`) to tell tokens apart.

The bot's user is in no organization. It isn't listed in Members and can't log in. An active bot is listed in People, with its BOT badge and only its name and avatar, and anyone who shares a channel with it can message it from there (a guest sees only those bots). People who share a channel with it can mention it there and send it a DM (see [Mentions and DMs](#mentions-and-dms)). The audit log records "created the bot …".

## Add the bot to channels

A new bot is in no channels and can do nothing. In its row in the Bots list, pick a channel from "Add to channel…". You can add it to any channel you are in, public or private, but not to DMs, and not to archived channels. Take it out of a channel with the × next to the channel's name.

Anyone who may add members to a channel can also add an active bot there like a person. They can pick it in "Add people", when creating the channel or from the channel menu, where it is marked BOT. They can also @mention it (see [Mentions](#mentions)). The channel's Members list shows the bot with its BOT badge, and the Bots list shows the channel too, because both read the same membership.

The channels it is in decide who can reach it: everyone in one of them, guests included, can @mention it there and open a DM with it. The Bots list shows only its channels, not its DMs.

## Revoke a bot

"Revoke" in the bot's row stops the token at once: the next request with it is a `401`. The bot leaves all its channels and DMs. Its DMs become read-only for the person in them. Messages it posted stay, with its name. The audit log records "revoked the bot …". To replace a leaked token, revoke the bot and create a new one.

## Authenticate

Send the token in an `Authorization: Bearer` header, and ask for JSON with `Accept: application/json` on every request. Without the `Accept` header the API answers `406` with `{"success":false,"errors":["Content-Type must be application/json"]}`, even if you sent `Content-Type: application/json`. Requests with a body also need `Content-Type: application/json`.

The examples below use these variables. `CHANNEL_ID` and `MESSAGE_ID` come from the responses.

```bash
export PARLETTO_URL=https://parletto.example.com
export PARLETTO_TOKEN=pbot_...
```

A request with a bot token never uses a browser session, and the bot always acts in the organization it was created in. Keep the token secret: anyone who has it can read and post in the bot's channels.

## Who the bot is

`GET /api/v1/bot` tells the bot who it is, so it doesn't have to hard-code its own ids. It's a cheap read, handy to check a token works.

```bash
curl -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  "$PARLETTO_URL/api/v1/bot"
```

```json
{
  "bot": {
    "id": 3,
    "name": "Deploy bot",
    "user_id": 42,
    "organization": { "id": 1, "name": "Acme" },
    "created_at": "2026-11-04T09:12:40Z",
    "last_used_at": "2026-11-04T10:03:18Z"
  },
  "rate_limits": {
    "read": { "limit": 300, "window_seconds": 60, "remaining": 299 },
    "write": { "limit": 30, "window_seconds": 60, "remaining": 30 }
  }
}
```

- `user_id` is the bot's user: the `user_id` on every message it posted.
- `name` is its current name, the one mentions of it show. `organization` is the organization it acts in, with its current name.
- `rate_limits` is where the bot stands on both [rate limits](#rate-limits): for reads and writes, the `limit`, the `window_seconds` it counts over and how many requests are `remaining` in the current window. This call counts as a read, so `read.remaining` already includes it and matches its `X-RateLimit-Remaining` header.
- The token is never in the answer. With a browser session this is a `403`.

## Quick start: an agent loop

[`docs/examples/bot-loop.sh`](examples/bot-loop.sh) is a whole bot in about 130 lines of bash, `curl` and `jq`. It answers every message that @mentions it, in any of its channels: it reacts 👀, replies in the thread, reads the replies it hasn't read yet and edits its reply with how many there were. It also follows edits, deletions and reactions, as in [Following your channels](#following-your-channels). Add the bot to a channel, then run it:

```bash
PARLETTO_URL=https://parletto.example.com PARLETTO_BOT_TOKEN=pbot_... CHANNEL_ID=1 \
  ./docs/examples/bot-loop.sh
```

`CHANNEL_ID` is only where it starts its cursor; after that it hears all its channels. The requests, in order:

1. [`GET /api/v1/bot`](#who-the-bot-is) for its `name` and `user_id`.
2. [`GET /api/v1/channels/$CHANNEL_ID/messages?limit=1`](#read-messages): the newest message's `id` is the starting cursor, so it answers only what comes after.
3. [`GET /api/v1/bot/events?after_id=$cursor&wait=25`](#polling-all-of-the-bots-channels-at-once), which [waits](#long-polling) up to 25 seconds for something new, keeping only events with `mentions_bot`. The bot's own messages never come back here, so it can't answer itself.
4. [`POST …/messages/$id/reactions`](#react-to-a-message) with 👀.
5. [`POST …/messages/$id/replies`](#reply-in-a-thread) with an [`Idempotency-Key`](#retries), keeping the reply's `message.id`.
6. [`GET …/messages/$id/thread?after_id=…`](#following-a-thread) and counts `replies`.
7. [`PATCH …/messages/$reply_id`](#edit-or-delete-a-message) to edit its own reply.

Then it moves its cursors (see [Following your channels](#following-your-channels)) and asks again at once: `wait=25` does the waiting. Any error stops it, with the `{"success":false,"errors":[…]}` body printed (see [Errors](#errors)). A test runs the same requests on every change, so the script and the fields it reads stay in step with the API.

## Following your channels

A bot that runs for days keeps one cursor per kind of change and sends them all back on every poll. [`bot-loop.sh`](examples/bot-loop.sh) keeps them in a JSON state file, so a restart picks up where it stopped:

```json
{ "after_id": 43, "edits_after": "2026-11-04T10:15:02.481920Z_0", "deletions_after": "2026-11-04T10:15:02.481920Z_0", "reactions_after": 118, "threads": { "17": 44 } }
```

| Send | Keep from each answer | Kept when |
|---|---|---|
| `after_id` | `newest_id` | `newest_id` is `null` (no new messages): keep the old one |
| `edits_after` | `edits_cursor` | never: always take the new one |
| `deletions_after` | `deletions_cursor` | never: always take the new one |
| `reactions_after` | `reactions_cursor` | never: always take the new one |
| `document_comments_after` | `document_comments_cursor` | never: always take the new one |
| thread `after_id`, per thread root | the thread read's `newest_id` | `null` (no new replies): keep the old one |

Start with only `after_id` (the newest `id` of a plain channel read). That first answer gives the other three event-feed cursors; from then on send all four: `GET /api/v1/bot/events?after_id=43&edits_after=…&deletions_after=…&reactions_after=118`. URL-encode the two string cursors. Save the cursors after handling the page: if the bot stops in between, it handles the page again, so make each step safe to repeat (an `Idempotency-Key` on posts, `"action": "add"` on reactions).

A page lists new messages, then edits, deletions and reactions. Each event's `event` says what to do:

- `"new"`: a message or a thread reply. Act on it if it's for the bot (`mentions_bot`, or a DM). Replies in threads come in here too, so the feed alone hears every thread the bot is in.
- `"edited"`: the whole message as it is now. Act on the new `content` if it changed an instruction. The same `id` and `edited_at` is the same edit: the script answers once per edit with `Idempotency-Key: edit-$id-$edited_at`. To see what the edit changed, read the message's [edit history](#edit-history).
- `"deleted"`: stop acting on that `id`, and forget its thread cursor. An id the bot never handled is safe to skip.
- `"reaction"`: someone `"added"` or `"removed"` an `emoji` on the bot's message `message_id`, for example ✅ to approve it.
- `"button_click"` (with [`clicks_after`](#clicks)): someone clicked the button `button_id` under the bot's message `message_id`.
- `"document.comment.created"` and `"document.comment.replied"` (with [`document_comments_after`](#document-comments)): someone commented on a passage of a document in one of the bot's channels, or replied in a comment thread. [Reply in the thread](#comments-on-documents) with its `thread_id`.

The feed doesn't replay what came before the bot heard a thread. When the bot joins a thread (an @mention in it), [read it](#following-a-thread) with `?after_id=` its thread cursor for that root (`0` the first time) and `limit=100`, and keep `newest_id` as the new thread cursor. Later, compare a top-level message's `last_reply_id`, on an `"edited"` event or any read, with that cursor: equal means the bot has read every reply, so it skips the thread read. Different means read again from the cursor.

Keep polling as before: at once while `has_more` is `true`, which covers all four lists, otherwise at once with [`wait=25`](#long-polling) or after a few seconds without it. A lost string cursor or a `400` for one: poll once without it for a fresh one, as in [Edits](#edits), [Deletions](#deletions) and [Reactions](#reactions). A test runs the same requests and checks each cursor round-trip on every change.

## Endpoints

Every response below is from a real request, shortened: `…` marks left-out fields, and whitespace in `content` is trimmed. Every success is a `200`.

### List the bot's channels

`GET /api/v1/channels` lists the channels the bot is in, sorted by name, and its DMs. Archived channels are not included.

```bash
curl -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  "$PARLETTO_URL/api/v1/channels"
```

```json
{
  "channels": [
    {
      "id": 1,
      "name": "General",
      "description": null,
      "kind": "public_channel",
      "only_owners_can_post": false,
      "join_leave_messages_enabled": true,
      "organization_id": 1,
      "archived": false,
      …
    }
  ]
}
```

`kind` is `public_channel`, `private_channel` or `direct_message`. A DM's `name` is the name of the person in it (their display name when they set one), and its `dm_user_ids` is their id. Its `members` lists the others in it (`id`, `name`, `bot`), and `system_dm` is `true` only for Parletto's welcome DM. `only_owners_can_post` is `true` for an announcement channel, where a bot can only reply in threads. `join_leave_messages_enabled` is `false` where the channel's owners turned off "Show when people join or leave": no "joined" or "left" [system lines](#read-messages) are posted there, while the others (renamed, description, pinned) still are. `membership` is the bot's own: `muted`, `notification_level` (see [Mute a channel](#mute-a-channel)) and `last_read_at`. `starred` is `true` for a channel the bot [starred](#star-a-channel), `muted` is `true` while the bot muted it (the same as `membership.muted`, also where `membership` is `null`), and `sidebar_section_id` is the id of the bot's [section](#file-a-channel-under-a-section) it is in, or `null`. `last_message_at` is when the channel's last message was posted, or `null` before the first one.

### Read one channel

`GET /api/v1/channels/:id` returns one channel or DM the bot is in, as [the list](#list-the-bots-channels) shows it, plus `member_count`: how many are in it, the bot included. Use it to check where a message will go before posting, without listing every channel. Messages are not included; [read them](#read-messages) separately. An archived channel, a channel the bot isn't in (public ones included) and another organization's channel are a `404` with `{"success":false,"errors":["Resource not found"]}`, the same as a missing one. Each call counts as one read.

```bash
curl -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  "$PARLETTO_URL/api/v1/channels/1"
```

```json
{
  "channel": {
    "id": 1,
    "name": "deploys",
    "description": "Where deploys are announced",
    "kind": "private_channel",
    "only_owners_can_post": false,
    "organization_id": 1,
    "archived": false,
    …
    "member_count": 4,
    "can_edit_description": false
  }
}
```

`can_edit_description` says whether the bot may [set the description](#set-a-channels-description): `true` in a public channel, `false` in a private channel or a DM.

### Set a channel's description

`PATCH /api/v1/channels/:id` with a `description` sets the line under the channel's name in the header, for example to keep a project's status current. It follows the rule for members: any member may set it in a public channel; in a private channel only its creator or an organization owner may, so a bot never can, nor in a DM. Members see the new description right away.

```bash
curl -X PATCH -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  -H "Content-Type: application/json" \
  -d '{"channel":{"description":"Status: PR #42 in review"}}' \
  "$PARLETTO_URL/api/v1/channels/$CHANNEL_ID"
```

```json
{ "success": true, "channel": { "id": 1, "name": "deploys", "description": "Status: PR #42 in review", … } }
```

- An empty `description` clears it. Over 250 characters is a `422`.
- `description` is all a bot may send: a `name`, `member_ids`, `only_owners_can_post`, `join_leave_messages_enabled`, `private` or any other field is a `403` with `{"success":false,"errors":["A bot can only change a channel's description"]}`, and nothing changes. Bots can't rename, archive or delete channels, or add people to one; they can [create a channel](#create-a-channel) with its members.
- A private channel or a DM is a `403` with `{"success":false,"errors":["Permission denied"]}`.
- An archived channel, a channel the bot isn't in and another organization's channel are a `404`.
- Setting the description counts as a [write](#rate-limits).

#### Change to a private channel (people only)

The same `PATCH /api/v1/channels/:id` with `"private": true` (top level or under `channel`) is channel details' "Change to a private channel". Only an organization owner who is in the channel can do it, so a bot always gets the `403` above. It is one way, as in Slack: a private channel can't be made public again.

```json
{ "private": true }
```

- The answer is the channel with `"kind": "private_channel"`. Its members keep it and its history, and a `"system_private"` line is posted. Everyone else loses it from browse, search and links, as for any private channel, and a pending guest invitation adds the guest to it only if whoever invited them is still in it.
- Everyone who could see it before gets the `channel_updated` event with `channel_kind` `private_channel`. A bot that is in it sees the new `kind` in [the channel list](#list-the-bots-channels). Outgoing webhooks stop sending its messages, as they only send public channels'.
- Anyone else, a guest or a bot is a `403` with `{"error":"Permission denied"}`.
- General, a default channel, an archived channel, a DM, a channel that is already private, and `"private": false` are a `422` with the reason in `errors`, for example `["The General channel can't be made private"]` or `["A channel can't be made public"]`.

#### Convert a group DM to a private channel (people only)

`POST /api/v1/channels/:id/convert_to_channel` with a `name` (and an optional `description`) is a group DM's "Convert to a private channel", as in Slack. Any person in a group DM of three or more can do it, but not a guest; a bot always gets `{"success":false,"errors":["Bots can't use this endpoint"]}` (`403`).

- It keeps its `id`, everyone in it, and every message, thread, file, pin and reaction. Each member's read point, unread count and notification level stay. Its `kind` becomes `private_channel` and the converter is its creator. A `"system_converted"` line is posted and the audit log records `channel_converted`.
- Its members get the `channel_converted` event: their sidebar lists it under Channels instead of Direct messages.
- A DM with fewer than three people, a note to self, a DM with a bot, an archived DM and a channel are a `422` with the reason in `errors`, for example `["Convert a group message with at least three people"]`. A name that is taken or invalid is a `422` with the same errors as [creating a channel](#create-a-channel).

### List a channel's members

`GET /api/v1/channels/:id/members` lists everyone in a channel or DM the bot is in, the bot included, sorted by name. The `user_id` on a message is the `id` here, so a bot can tell who it is answering and mention them by their current name.

```bash
curl -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  "$PARLETTO_URL/api/v1/channels/1/members"
```

```json
[
  { "id": 3, "name": "Gail Guest", "bot": false, "photo_url": null, "guest": true },
  { "id": 1, "name": "Olive Owner", "bot": false, "photo_url": "https://assets.example.com/users/1/photos/a1b2c3", "guest": false },
  { "id": 42, "name": "Spar agent", "bot": true, "photo_url": null, "guest": false }
]
```

`bot` is `true` for bots, the bot itself among them. `guest` is `true` for the organization's guests. `photo_url` is their photo, or `null` without one. Emails are never included. `name` is the full name, which the list is sorted by and  use; `display_name` is the shorter name someone chose in Settings → About Me, shown next to their messages, or `null` (the examples leave it out).

In a big channel, page through the members the way Slack's `conversations.members` does. Add `?limit=` (1 to 1000), and the answer becomes `{ "members": [ … ], "next_cursor": "…" }` with the first `limit` members in the same order. Pass `next_cursor` back as `?cursor=` for the next page. `next_cursor` is `null` on the last page. A `limit` out of range or a cursor that wasn't given out is a `400`. Without `limit`, the answer is the whole list as above.

```bash
curl -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  "$PARLETTO_URL/api/v1/channels/1/members?limit=200&cursor=$NEXT_CURSOR"
```

### List the organization's people

`GET /api/v1/people` is the People directory: everyone in the bot's organization, as a member who isn't an owner sees it, sorted by name, 50 a page. Use it to turn a `user_id` from a message into a name when that person isn't in the channel at hand, and mention them by that name. `?q=` matches the name, the display name or the title, ignoring case, and `?page=2` gets the next page while `has_more` is `true`.

```bash
curl -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  "$PARLETTO_URL/api/v1/people?q=designer"
```

```json
{
  "people": [
    {
      "id": 2,
      "name": "Mia Member",
      "display_name": "Mia",
      "title": "Product Designer",
      "pronouns": "she/her",
      "description": null,
      "time_zone": "Europe/Berlin",
      "guest": false,
      "photo_url": null
    },
    { "id": 42, "name": "Spar agent", "bot": true, "can_message": false, "photo_url": null }
  ],
  "page": 1,
  "has_more": false
}
```

- Emails are never included: a bot is never an organization owner.
- Guests are listed with `"guest": true`; deactivated people aren't listed.
- The organization's active bots are listed too, the bot itself among them, with only `id`, `name`, `bot`, `can_message` and `photo_url`. `can_message` is always `false` for a bot token, because bots don't open DMs.
- Only the bot's own organization's people are listed. The list counts as a [read](#rate-limits).

### Read messages

`GET /api/v1/channels/:channel_id/messages` returns the newest 20 messages of the channel's timeline, oldest first. Thread replies are not included, except those also sent to the channel.

```bash
curl -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  "$PARLETTO_URL/api/v1/channels/$CHANNEL_ID/messages"
```

```json
{
  "success": true,
  "messages": [
    {
      "id": 1,
      "kind": "message",
      "content": "<div class=\"trix-content\">\n  <div>Hello everyone! Welcome to Parletto!</div>\n</div>",
      "user_id": 1,
      "channel_id": 1,
      "thread_root_id": null,
      "also_in_channel": false,
      "created_at": "2026-10-29T11:56:17Z",
      "edited": false,
      "reply_count": 2,
      "last_reply_id": 44,
      "deleted": false,
      "user": { "id": 1, "name": "Alice Johnson", "guest": false, "bot": false, "photo_url": null, … },
      "reactions": [],
      …
    }
  ],
  "has_more": false,
  "oldest_id": 1
}
```

- `user.name` is the name shown next to the message: the author's display name when they set one, or else their full name. `user.full_name` is always the full name and `user.display_name` the display name or `null`. To @mention the author, use `user.full_name`.
- `content` is HTML. (A development server also wraps it in `<!-- BEGIN … -->` comments naming the view files. Production doesn't.)
- `user.bot` is `true` for messages posted by a bot.
- `kind` is `"message"` for a message someone wrote and `"system_join"` for the line Parletto posts when someone joins a channel ("Bo joined #General"). `user` is the person who joined. The other channel events have their own system kinds, with `user` the person who acted: `"system_leave"` ("Ada left #general"), `"system_remove"` ("Ada removed Bo from #general"), `"system_rename"` ("Ada renamed the channel from #old to #new"), `"system_description"` ("Ada set the channel description: …" or "Ada removed the channel description"), `"system_archive"` and `"system_unarchive"` ("Ada archived this channel"), and `"system_private"` ("Ada made this channel private"). Treat any `kind` other than `"message"` as a system line. A system line takes no replies, reactions, pins or edits (those answer 422 or 404). Search never finds it. The event feed includes it, so check `kind` before answering. Bots can't post one: `kind` in a request is ignored.
- `reply_count` is how many replies a top-level message has, not counting deleted ones. `last_reply_id` is the id of the newest of them, or `null` when there are none. When every reply is deleted, they are `0` and `null`. A reply has `0` and `null`. Keep the `last_reply_id` you last saw and [read the thread](#read-a-thread) only when it changes. Every message a bot reads has both fields: here, in [the event feed](#polling-all-of-the-bots-channels-at-once), in [one message](#read-one-message) and in a thread's `root_message`. People's reads have no `last_reply_id`, and their `reply_count` still counts deleted replies. The `repliers` that people's reads carry on a top-level message (the faces of its reply row) are left out of bot reads.
- `attachments` lists the files in the message, with a `download_path` for the bot's token (see [Attaching files](#attaching-files)).
- The bot's own messages are included. To skip them, leave out those whose `user_id` is the bot's [`user_id`](#who-the-bot-is).
- For older messages, while `has_more` is `true`, pass `oldest_id` as `before_id`: `…/messages?before_id=1`.
- `?around=MESSAGE_ID` returns up to 10 messages on each side of that message, with `has_newer`, `target_id` and `target_thread_root_id`.
- `?around_date=TIME` (ISO 8601, e.g. `2026-12-25T00:00:00-05:00`) returns the same page around the first message at or after that time, skipping deleted ones; `target_id` is that message. A time after the newest message lands on the newest, one before the first lands on the first, and an empty channel gives an empty `messages` with a `null` `target_id`. Give the offset of the day you mean: the web app's "Jump to date" sends the person's local midnight. A time that isn't ISO 8601 is a `400` (`["around_date is invalid"]`), and so is combining it with `after_id`, `before_id` or `around`.

#### Polling for new messages

`?after_id=MESSAGE_ID` returns up to 20 messages that came after that one, oldest first, with `has_more` (more newer messages remain), `oldest_id` and `newest_id`. Keep `newest_id` from each answer and pass it as the next `after_id`. While `has_more` is `true`, ask again at once. When it's `false`, wait before the next poll. A page with no new messages has an empty `messages` and a `null` `newest_id`, so keep your old cursor. A deleted message's id works as a cursor too, and a message deleted after the cursor comes back as in a plain read, with `deleted` `true` and empty content. An id past the newest message gives an empty page, and `after_id=0` starts from the oldest message. To start, take the newest `id` from a plain read. Polling marks nothing as read. `after_id` can't be combined with `before_id` or `around` (`400`).

To catch up after downtime in fewer requests, add `limit`: `…/messages?after_id=$NEWEST_ID&limit=100` returns up to 100 messages a page instead of 20, with `has_more`, `oldest_id` and `newest_id` as above. `limit` works on plain reads and `before_id` too. It is never an error: above 100 counts as 100, and a missing, non-numeric, `0` or negative value gives the usual 20. It doesn't change `around`, which keeps its 10 messages each side.

```bash
curl -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  "$PARLETTO_URL/api/v1/channels/$CHANNEL_ID/messages?after_id=$NEWEST_ID"
```

```json
{
  "success": true,
  "messages": [ { "id": 42, … }, { "id": 43, … } ],
  "has_more": false,
  "oldest_id": 42,
  "newest_id": 43
}
```

Each poll counts against the bot's 300 reads a minute (see [Rate limits](#rate-limits)), so poll every few seconds, not in a tight loop. The [event feed](#polling-all-of-the-bots-channels-at-once) can [long-poll](#long-polling) instead.

#### Polling all of the bot's channels at once

A bot in several channels, or one that needs to hear replies in threads, should poll `GET /api/v1/bot/events?after_id=MESSAGE_ID` instead: one request covers every channel the bot is in. It returns up to 20 new messages from all of those channels, oldest first. Top-level messages and thread replies are both included, also replies that weren't sent to the channel. Each event is a message like the ones above. Its `channel_id` says where it was posted, and `thread_root_id` is the id of the message a reply answers (`null` for a top-level message). The bot's DMs are included, DMs between other people never are. The bot's own messages and deleted messages are left out. Membership is checked on every request, so a channel the bot was removed from drops out right away. Each event has `mentions_bot` (see [Mentions and DMs](#mentions-and-dms)). To catch up a thread, for example after losing the cursor or for a thread started before the bot was added, [read it](#read-a-thread) instead of paging the whole feed.

Paging works as for `after_id` above: keep `newest_id` and pass it as the next `after_id`, ask again at once while `has_more` is `true`, and keep your old cursor when `events` is empty and `newest_id` is `null`. A deleted message's id works as a cursor too. Message ids grow across all channels, so to start, take the newest `id` from a plain read of any of the bot's channels. Messages after it in its other channels then come in the first poll. `after_id=0` starts from the oldest message instead. Without `after_id` the answer is a `400`. Only bots can use this endpoint: with a browser session it is a `403` with `{"success":false,"errors":["Only bots can use this endpoint"]}`. Each poll counts as one read.

To catch up faster after downtime, add `limit` (`&limit=100`): it works as on channel reads, up to 100 events a page, and a missing, non-numeric, `0` or negative value gives 20. `has_more` and `newest_id` follow the page. With `edits_after` it sizes the [edits](#edits) list too, with `deletions_after` the [deletions](#deletions) list, with `reactions_after` the [reactions](#reactions) list, with `reminders_after` the [reminders](#reminders) list, with `commands_after` the [commands](#commands) list, with `clicks_after` the [clicks](#clicks) list, and with `document_comments_after` the [document comments](#document-comments) list.

```bash
curl -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  "$PARLETTO_URL/api/v1/bot/events?after_id=$NEWEST_ID"
```

```json
{
  "success": true,
  "events": [
    { "event": "new", "edited_at": null, "id": 42, "channel_id": 1, "thread_root_id": null, "user": { "id": 2, "name": "Bob", … }, … },
    { "event": "new", "edited_at": null, "id": 43, "channel_id": 3, "thread_root_id": 17, "also_in_channel": false, … }
  ],
  "has_more": false,
  "newest_id": 43,
  "edits_cursor": "2026-11-04T10:15:02.481920Z_0",
  "deletions_cursor": "2026-11-04T10:15:02.481920Z_0",
  "reactions_cursor": 118,
  "reminders_cursor": "2026-11-04T10:15:02.481920Z_0"
}
```

##### Long polling

Add `wait` (`&wait=25`) and the feed answers as soon as there is something to answer with, instead of the bot asking every few seconds. With nothing new on any cursor the poll sent (`after_id` and whichever of `edits_after`, `deletions_after`, `reactions_after`, `reminders_after`, `commands_after`, `clicks_after` and `document_comments_after` it has), the request is held for up to `wait` seconds. Something that arrives in that time comes back within about half a second, in the same answer as an ordinary poll. If nothing arrives, the answer is the usual empty page, with fresh cursors, after `wait` seconds. Something already waiting comes back at once.

- `wait` is whole seconds, up to `25`. A bigger value counts as `25`, and `0`, a missing value or anything that isn't a whole number means no wait, as before.
- Use `wait=25` and ask again as soon as each answer is handled, with no delay of your own. An idle bot then makes about 2 requests a minute instead of 12 or more, and still hears a message within a second. Each request is still one read (see [Rate limits](#rate-limits)).
- A held request takes one of the server's request threads until it answers, so run one poller per bot, not one per channel or per thread. The [feed](#polling-all-of-the-bots-channels-at-once) already covers all of them.
- Keep your HTTP client's read timeout above 25 seconds (30 is fine), and any proxy's in front of Parletto too.
- Bots that don't send `wait` work exactly as before.
- Polls that come back empty leave nothing in the server's log at the default `info` level. A poll that returns events logs one line, `Bot events: 3 events for bot #12`. With `RAILS_LOG_LEVEL=debug` every poll is logged in full again.

##### Edits

When a person edits a message the bot may already have read, for example to fix a typo in an instruction, the feed can tell the bot. Each event has `event`, `"new"` for a message after `after_id` and `"edited"` for an edit, and `edited_at`, the time of the message's latest edit to the microsecond (`null` if it was never edited). Every answer also has `edits_cursor`, an opaque string. Pass it back as `edits_after` with the next poll, next to `after_id`, and keep the new `edits_cursor` from each answer, empty page or not:

```bash
curl -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  "$PARLETTO_URL/api/v1/bot/events?after_id=$NEWEST_ID&edits_after=$EDITS_CURSOR"
```

With `edits_after`, the answer lists, after the new messages, up to 20 messages with an id up to `after_id` that were edited after that cursor, oldest edit first. Each is the whole message as it is now, with its current `content`, its own `id` and `"event": "edited"`. The same messages are visible as for new ones: the bot's channels and its own DMs, never other people's DMs, channels the bot isn't in, deleted messages or its own.

How the two cursors work together:

- An edit doesn't move `after_id`. `newest_id` is still the newest new message, `null` when a page has only edits, so the bot never reprocesses the messages in between.
- Each edit comes back once. A message edited twice between two polls comes back once, with its latest content. A message a page returns as new already has its edited content, so it doesn't come back as an edit as well.
- `has_more` is `true` when new messages or edits remain. Ask again at once with both new cursors.
- The first `edits_cursor`, from a poll without `edits_after`, starts at that moment, so edits made before it never come back. Without `edits_after` the feed lists new messages only, as before.
- A malformed `edits_after` is a `400` `["edits_after is invalid"]`. If the bot loses the cursor, poll once without `edits_after` for a fresh one, and [read the thread](#read-a-thread) or [the message](#read-one-message) if it may have missed an edit.
- An `"edited"` event with the same `id` and `edited_at` as one the bot already handled is the same edit, and safe to skip.

##### Deletions

When a person deletes a message the bot may already have read, for example an owner withdrawing an instruction, the feed can tell the bot so it stops acting on it. Every answer has `deletions_cursor`, an opaque string like `edits_cursor`. Pass it back as `deletions_after` with the next poll, next to `after_id` (and the other cursors the bot uses), and keep the new `deletions_cursor` from each answer, empty page or not:

```bash
curl -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  "$PARLETTO_URL/api/v1/bot/events?after_id=$NEWEST_ID&deletions_after=$DELETIONS_CURSOR"
```

With `deletions_after`, the answer lists, after the new messages and edits, up to 20 (or `limit`) messages with an id up to `after_id` that were deleted after that cursor, oldest deletion first. A deleted event says which message is gone and when, never what it said:

```json
{ "event": "deleted", "id": 40, "channel_id": 1, "thread_root_id": null, "deleted_at": "2026-11-04T10:15:02.481920Z" }
```

- The messages are the same as for edits: the bot's channels and its own DMs, never other people's DMs, channels the bot isn't in or the bot's own messages. A message deleted by its author, by an owner or by message retention is listed alike. A deleted thread root is one event: its replies aren't deleted with it.
- Each deletion comes back once. A deletion doesn't move `after_id`: `newest_id` is `null` when a page has only deletions. `has_more` is `true` when new messages, edits, deletions or reactions remain.
- A message deleted before the bot got it as new never comes back at all. Once in a while the bot may get a `"deleted"` event for an id it never handled, a message deleted while the poll was answered; skip it.
- The first `deletions_cursor`, from a poll without `deletions_after`, starts at that moment, so older deletions never come back. Without `deletions_after` there are no deleted events.
- A malformed `deletions_after` is a `400` `["deletions_after is invalid"]`. If the bot loses the cursor, poll once without `deletions_after` for a fresh one, and [read the message](#read-one-message) it's acting on to check it is still there.

##### Reactions

The feed can also tell the bot when someone reacts to one of its own messages, so an owner can approve a proposal with ✅ instead of typing. Every answer has `reactions_cursor`, a number. Pass it back as `reactions_after` with the next poll, next to `after_id` (and `edits_after` if the bot uses it), and keep the new `reactions_cursor` from each answer, empty page or not:

```bash
curl -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  "$PARLETTO_URL/api/v1/bot/events?after_id=$NEWEST_ID&reactions_after=$REACTIONS_CURSOR"
```

With `reactions_after`, the answer lists, after the new messages and edits, up to 20 (or `limit`) reactions added to or removed from the bot's own messages since that cursor, oldest first:

```json
{ "event": "reaction", "id": 118, "action": "added", "emoji": "✅", "message_id": 40, "channel_id": 1, "thread_root_id": null, "user": { "id": 2, "name": "Bob" }, "reacted_at": "2026-11-04T10:15:02.481920Z" }
```

- `action` is `"added"` or `"removed"`, and `user` is whoever reacted. `message_id` is the bot's message, a top-level one or a reply (`thread_root_id`). A custom emoji is its `":name:"`.
- Only reactions on the bot's own messages are listed, in the channels and DMs the bot is in now and on messages that aren't deleted. Reactions on other people's messages and the bot's own reactions never are.
- Each change comes back once. Adding and then removing between two polls is two events, in that order, so the last one for a `message_id`, `user` and `emoji` is the current state. An `"add"` of a reaction that's already there changes nothing and lists nothing.
- A reaction doesn't move `after_id`: `newest_id` is `null` when a page has only reactions. `has_more` is `true` when new messages, edits or reactions remain.
- The first `reactions_cursor`, from a poll without `reactions_after`, starts at the newest reaction so far, so older ones never come back. `reactions_after=0` lists every reaction logged since this feature shipped. Without `reactions_after` there are no reaction events.
- `reactions_after` that isn't a whole number is a `400` `["reactions_after is invalid"]`. If the bot loses the cursor, poll once without it for a fresh one; a message's current reactions are in [the message](#read-one-message).

##### Reminders

When one of the bot's own [reminders](#set-a-reminder) fires, the feed tells it, so an agent follows up on an instruction when it said it would. Every answer has `reminders_cursor`, an opaque string like `edits_cursor`. Pass it back as `reminders_after` with the next poll, next to `after_id` (and the other cursors the bot uses), and keep the new `reminders_cursor` from each answer, empty page or not:

```bash
curl -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  "$PARLETTO_URL/api/v1/bot/events?after_id=$NEWEST_ID&reminders_after=$REMINDERS_CURSOR"
```

With `reminders_after`, the answer lists, after the other events, up to 20 (or `limit`) of the bot's reminders that fired after that cursor, in the order they fired:

```json
{ "event": "reminder", "id": 7, "message_id": 40, "channel_id": 1, "thread_root_id": null, "remind_at": "2026-11-05T11:00:00Z", "fired_at": "2026-11-05T11:00:01.204518Z" }
```

- `id` is the reminder's, `message_id` the message it was set on, a top-level one or a reply (`thread_root_id`). [Read the message](#read-one-message) for what it says now.
- A reminder fires at `remind_at`, or a little after: `fired_at` is when it did. Each comes back once. A reminder doesn't move `after_id`: `newest_id` is `null` when a page has only reminders, and `has_more` is `true` while any kind of event remains.
- A reminder on a message that was deleted, or in a channel the bot left by then, never fires and never comes back.
- The first `reminders_cursor`, from a poll without `reminders_after`, starts at that moment, so reminders that fired before it never come back. Without `reminders_after` there are no reminder events. Start polling with it before the first reminder is due.
- A malformed `reminders_after` is a `400` `["reminders_after is invalid"]`. If the bot loses the cursor, poll once without it for a fresh one; reminders that haven't fired yet are in `GET /api/v1/message_reminders`.

##### Commands

When someone runs one of the bot's [slash commands](#slash-commands), the feed tells it. Every answer has `commands_cursor`, an opaque string like `reminders_cursor`. Pass it back as `commands_after` with the next poll, next to `after_id` (and the other cursors the bot uses), and keep the new `commands_cursor` from each answer, empty page or not:

```bash
curl -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  "$PARLETTO_URL/api/v1/bot/events?after_id=$NEWEST_ID&commands_after=$COMMANDS_CURSOR"
```

With `commands_after`, the answer lists, after the other events, up to 20 (or `limit`) of the times people ran the bot's commands since that cursor, oldest first:

```json
{ "event": "command", "id": 12, "name": "deploy", "text": "prod", "channel_id": 1, "user": { "id": 3, "name": "Ada" }, "invoked_at": "2026-11-05T11:00:01.204518Z" }
```

- `name` is the command without its `/`, and `text` what the person typed after it, trimmed (`""` for nothing). `channel_id` is the channel or DM it was run in; answer there with [a message](#post-a-message) if the command calls for one, since nobody else saw it.
- Each run comes back once. A run doesn't move `after_id`: `newest_id` is `null` when a page has only commands, and `has_more` is `true` while any kind of event remains.
- A run in a channel the bot has left since doesn't come back.
- The first `commands_cursor`, from a poll without `commands_after`, starts at that moment, so earlier runs never come back. Without `commands_after` there are no command events. Start polling with it before registering commands.
- A malformed `commands_after` is a `400` `["commands_after is invalid"]`. If the bot loses the cursor, poll once without it for a fresh one.

##### Clicks

When someone clicks one of the [buttons](#buttons) under the bot's own messages, the feed tells it. Every answer has `clicks_cursor`, a number like `reactions_cursor`. Pass it back as `clicks_after` with the next poll, next to `after_id` (and the other cursors the bot uses), and keep the new `clicks_cursor` from each answer, empty page or not:

```bash
curl -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  "$PARLETTO_URL/api/v1/bot/events?after_id=$NEWEST_ID&clicks_after=$CLICKS_CURSOR"
```

With `clicks_after`, the answer lists, after the other events, up to 20 (or `limit`) clicks since that cursor, oldest first:

```json
{ "event": "button_click", "id": 31, "message_id": 40, "button_id": "approve", "channel_id": 1, "thread_root_id": null, "user": { "id": 3, "name": "Ada" }, "clicked_at": "2026-11-05T11:00:01.204518Z" }
```

- `button_id` is the `id` the bot gave the button, and `message_id` the bot's message, a top-level one or a reply (`thread_root_id`). `user` is whoever clicked.
- Each person has one choice per message. Clicking another button replaces it and comes back as a new click with a higher `id`; clicking the button they already chose changes nothing and lists nothing. If someone changes their mind between two polls, only the new choice comes back.
- Only clicks on the bot's own messages that aren't deleted are listed, in the channels and DMs the bot is in now.
- A click doesn't move `after_id`: `newest_id` is `null` when a page has only clicks, and `has_more` is `true` while any kind of event remains.
- The first `clicks_cursor`, from a poll without `clicks_after`, starts at the newest click so far, so older ones never come back. `clicks_after=0` lists every current choice. Without `clicks_after` there are no click events.
- `clicks_after` that isn't a whole number is a `400` `["clicks_after is invalid"]`. If the bot loses the cursor, poll once without it for a fresh one; a message's current choices are its `button_choices` in [the message](#read-one-message).

##### Document comments

When someone comments on a passage of a [document](#documents) in one of the bot's channels, or replies in a comment thread, the feed tells it. Every answer has `document_comments_cursor`, a number like `reactions_cursor`. Pass it back as `document_comments_after` with the next poll, next to `after_id` (and the other cursors the bot uses), and keep the new `document_comments_cursor` from each answer, empty page or not:

```bash
curl -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  "$PARLETTO_URL/api/v1/bot/events?after_id=$NEWEST_ID&document_comments_after=$COMMENTS_CURSOR"
```

With `document_comments_after`, the answer lists, after the other events, up to 20 (or `limit`) comments since that cursor, oldest first:

```json
{
  "event": "document.comment.created",
  "document_id": 7,
  "document_title": "Release plan",
  "channel_id": 1,
  "thread_id": 12,
  "comment_id": 31,
  "quoted_text": "We ship the beta in May.",
  "text": "Is May realistic, @Docs bot?",
  "author": { "id": 3, "name": "Ada" },
  "url": "https://chat.example.com/organizations/1/channels/1?tab=docs&doc=7&comment=12#comment-12",
  "created_at": "2026-12-29T10:12:03.204518Z"
}
```

- `"document.comment.created"` is the comment that opened a thread on `quoted_text`, the passage the person selected; `"document.comment.replied"` is a later comment in the thread `thread_id`, by anyone but the bot. `text` is the comment, plain text, where `@Full Name` mentions a channel member.
- `url` opens the document on that thread in the web app. `author` is `null` for a comment whose author has since been deleted.
- The bot's own comments are never listed. Comments on documents of every channel the bot is in now are, whoever wrote the document, and whether or not the thread is resolved.
- Resolving, reopening and deleting comments aren't events. [Read the threads](#comments-on-documents) for their state.
- A comment doesn't move `after_id`: `newest_id` is `null` when a page has only comments, and `has_more` is `true` while any kind of event remains.
- The first `document_comments_cursor`, from a poll without `document_comments_after`, starts at the newest comment so far, so older ones never come back. `document_comments_after=0` lists every comment. Without `document_comments_after` there are no comment events.
- `document_comments_after` that isn't a whole number is a `400` `["document_comments_after is invalid"]`. If the bot loses the cursor, poll once without it for a fresh one.

### Read one message

`GET /api/v1/channels/:channel_id/messages/:message_id` returns one message of a channel or DM the bot is in, a top-level message or a reply, like the ones in [Read messages](#read-messages), with `channel_id`, `thread_root_id` and `mentions_bot`. A deleted message is a `404`, as is a message in a channel the bot isn't in or under another channel's id.

```bash
curl -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  "$PARLETTO_URL/api/v1/channels/$CHANNEL_ID/messages/$MESSAGE_ID"
```

```json
{
  "success": true,
  "message": { "id": 43, "channel_id": 3, "thread_root_id": 17, "mentions_bot": true, "user": { "id": 2, "name": "Bob", … }, … }
}
```

#### Edit history

`GET /api/v1/channels/:channel_id/messages/:message_id/edit_history` shows what an edited message said before, so the bot can see what an edit changed in an instruction. It is the answer a person in the channel gets: `current_version` with the current `content` and `updated_at`, and `edits`, each earlier version's `content` and `edited_at`, when it was replaced, newest first. A message that was never edited has an empty `edits`. A deleted message, even the bot's own, is a `404`, as is a message in a channel the bot isn't in or under another channel's id. It counts as a read.

```bash
curl -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  "$PARLETTO_URL/api/v1/channels/$CHANNEL_ID/messages/$MESSAGE_ID/edit_history"
```

```json
{
  "success": true,
  "current_version": { "content": "<div>Deploy tomorrow</div>", "updated_at": "2026-11-05T09:12:00Z" },
  "edits": [
    { "content": "<div>Deploy today</div>", "edited_at": "2026-11-05T09:12:00Z" },
    { "content": "<div>Deploy now</div>", "edited_at": "2026-11-05T09:05:00Z" }
  ]
}
```

### Read a thread

`GET /api/v1/channels/:channel_id/messages/:message_id/thread` returns the thread's first message as `root_message` and its newest 50 replies, oldest first, in a channel or DM the bot is in. If `:message_id` is a reply, it returns that reply's whole thread. For older replies, while `has_more` is `true`, pass `oldest_id` as `before_id`: `…/thread?before_id=43`. `?around=REPLY_ID` starts a few replies before that reply and runs to the newest. Each message has `mentions_bot`.

```bash
curl -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  "$PARLETTO_URL/api/v1/channels/$CHANNEL_ID/messages/$MESSAGE_ID/thread"
```

```json
{
  "success": true,
  "root_message": { "id": 17, "thread_root_id": null, "reply_count": 2, "last_reply_id": 44, "mentions_bot": true, … },
  "replies": [
    { "id": 43, "thread_root_id": 17, "mentions_bot": false, … },
    { "id": 44, "thread_root_id": 17, "user": { "id": 5, "name": "Deploy bot", "bot": true, … }, … }
  ],
  "has_more": false,
  "oldest_id": 43,
  "older_reply_count": 0,
  "first_new_reply_id": 44
}
```

- `older_reply_count` is how many replies before `oldest_id` aren't deleted, `0` when `has_more` is `false`. Add the page's replies that aren't deleted to it for the thread's reply count. It isn't in an `after_id` answer.
- `first_new_reply_id` is the oldest reply from someone else since the bot last [marked the thread read](#threads-you-are-in), in a thread it started or replied to; `null` without new replies, in a thread it never wrote in, and with `after_id`. Reading the thread doesn't mark it read. In the app, the thread panel puts a "New replies" line before this reply.
- A thread whose first message is deleted, or a deleted reply's id, is a `404`. A deleted reply in a readable thread stays in its place with `"deleted": true` and empty `content`, as in the channel timeline.

#### Following a thread

An agent that follows one long thread, such as a ticket's, should read only the new replies. `?after_id=REPLY_ID` returns up to 20 replies that came after that one, oldest first, with `root_message`, `has_more` (more newer replies remain), `oldest_id` and `newest_id`, like [polling a channel](#polling-for-new-messages). Keep `newest_id` and pass it as the next `after_id`. While `has_more` is `true`, ask again at once. A page with no new replies has an empty `replies` and a `null` `newest_id`, so keep your old cursor. `after_id=0` starts from the first reply. `limit` works as on channel reads: up to 100 a page, and a missing, non-numeric, `0` or negative value gives 20. Without `after_id`, `limit` is ignored and the thread read is as above.

```bash
curl -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  "$PARLETTO_URL/api/v1/channels/$CHANNEL_ID/messages/$MESSAGE_ID/thread?after_id=$NEWEST_ID&limit=100"
```

```json
{
  "success": true,
  "root_message": { "id": 17, "reply_count": 4, "last_reply_id": 46, … },
  "replies": [ { "id": 45, "thread_root_id": 17, … }, { "id": 46, "thread_root_id": 17, … } ],
  "has_more": false,
  "oldest_id": 45,
  "newest_id": 46
}
```

- Deleted replies are left out of these pages, as they are from `reply_count` and `last_reply_id`, so once you're caught up `newest_id` is the root's `last_reply_id`. Compare it with the `last_reply_id` in your channel reads to know whether to poll the thread at all.
- The cursor is just a number. A deleted reply's id works, an id from another thread counts as that position, and a non-numeric one counts as `0`. None of them is an error.
- `after_id` can't be combined with `before_id` or `around` (`400`).
- Reading marks nothing as read: nobody's unread counts change, the bot's included. To reset the bot's own count for a thread, [mark it read](#threads-you-are-in).
- Reading one message and reading a thread each count as one read.

#### Threads you are in

`GET /api/v1/threads` lists the threads the bot started or replied to, in the channels and DMs it is in, those with new replies first, then newest reply first, so an agent finds its open ticket threads without reading every channel. It is the list a person gets on their Threads page, with the same JSON, 30 a page:

```bash
curl -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  "$PARLETTO_URL/api/v1/threads?page=1"
```

```json
{
  "threads": [
    {
      "id": 17,
      "channel": { "id": 2, "name": "support", "kind": "public_channel" },
      "root": { "id": 17, "excerpt": "Ticket: the deploy is stuck", "created_at": "2026-11-05T09:00:00Z", "user": { "id": 3, "name": "Ana" } },
      "last_reply": { "id": 46, "excerpt": "It fails on CI", "created_at": "2026-11-05T10:12:03Z", "user": { "id": 3, "name": "Ana" } },
      "reply_count": 3,
      "new_reply_count": 2,
      "first_new_reply_id": 45
    }
  ],
  "page": 1,
  "has_more": false
}
```

- For the next page, ask for `?page=2` while `has_more` is `true`.
- `first_new_reply_id` is the oldest reply from someone else since the bot last marked the thread read, `null` when `new_reply_count` is `0`. [Follow the thread](#following-a-thread) from just before it with `after_id`.
- `new_reply_count` counts other people's replies since the bot took part in the thread, as a person's count does until they open it. Once the bot has caught up, mark the thread read and the count goes back to `0` until someone else replies:

  ```bash
  curl -X POST -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
    "$PARLETTO_URL/api/v1/channels/$CHANNEL_ID/messages/$MESSAGE_ID/mark_read"
  ```

  It answers `{"success":true}`. `MESSAGE_ID` is the root or any reply in the thread. Only the bot's own counts change: its `new_reply_count` for the thread goes to `0`, and its unread count for the channel loses the thread's unread replies it counted: a reply also sent to the channel, or a thread-only reply that @mentions it. Other unread messages in the channel stay counted, and the count never goes below `0`. A channel the bot isn't in is a `404`, and marking a thread read counts as a [write](#rate-limits). Without marking, compare `last_reply.id` with the newest reply you've seen and [follow the thread](#following-a-thread) from there.
- Once the bot is done with a thread, such as a closed ticket's, mute it so new replies stop counting. The same request unmutes it:

  ```bash
  curl -X PATCH -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
    "$PARLETTO_URL/api/v1/channels/$CHANNEL_ID/messages/$MESSAGE_ID/thread/mute"
  ```

  It answers `{"success":true,"muted":true}`, or `"muted":false` after unmuting, as it does for a person. `MESSAGE_ID` is the root or any reply in the thread. While the thread is muted, other people's replies don't raise its `new_reply_count`, unless one @mentions the bot; the count keeps what it had, so mark the thread read first if you want it at `0`. The thread stays in the list. Unmuting makes new replies count again; replying in the thread unmutes it too. A reply also sent to the channel still counts in the channel, which goes by the channel's own mute. Only the bot's own setting changes. In a thread the bot hasn't taken part in, the first request follows it (`"muted":false`) and the next mutes it. To set the state rather than toggle it, so a retry is safe, send `{"muted":true}` or `{"muted":false}` as JSON; anything else is a `422`. A channel the bot isn't in, another organization's, a message from another channel or a deleted root is a `404`. Muting and unmuting count as a [write](#rate-limits).
- To check for new replies in one cheap call, `GET /api/v1/threads/unread` answers `{"unread_threads":2,"unread_mentions":1}`: how many of these threads have a `new_reply_count` above `0`, which makes a person's Threads sidebar link bold, and how many of those new replies @mention the bot, its badge. Replies in a muted thread don't count, so mark a thread read before muting it. Channels the bot left, deleted channels and other organizations' channels stay out. It counts as a [read](#rate-limits).
- A thread joins the list once the bot [replies in it](#reply-in-a-thread), or when a person replies to a message the bot posted. A mention alone doesn't add it.
- Channels the bot left, deleted channels and other organizations' channels stay out, as do deleted roots and threads whose replies are all deleted.
- The list counts as a [read](#rate-limits).

#### Unreads in all of the bot's channels

`GET /api/v1/unreads` lists every channel and DM the bot is in that has messages it hasn't read, so an agent catches up in one call. It is a person's All unreads page, with the same JSON: starred first, then the channel with the newest message, each with its unread count and its first 20 unread messages, oldest first:

```bash
curl -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  "$PARLETTO_URL/api/v1/unreads"
```

```json
{
  "groups": [
    {
      "id": 2,
      "name": "support",
      "kind": "public_channel",
      "starred": false,
      "unread_count": 3,
      "more_count": 0,
      "messages": [
        { "id": 45, "thread_root_id": null, "in_thread_only": false, "excerpt": "Ticket: the deploy is stuck", "created_at": "2026-11-05T09:00:00Z", "user": { "id": 3, "name": "Ana" } },
        { "id": 46, "thread_root_id": 17, "in_thread_only": true, "excerpt": "It fails on CI", "created_at": "2026-11-05T10:12:03Z", "user": { "id": 3, "name": "Ana" } }
      ]
    }
  ]
}
```

- `unread_count` is the bot's own badge for the channel: other people's messages since the bot's read point, and replies only in a thread that @mention it (unless it [muted the thread](#threads-you-are-in)). Other thread replies are on [its threads](#threads-you-are-in), not here, as in Slack. `more_count` is how many more there are after the 20 listed; read them with [Read messages](#read-messages).
- A message with `in_thread_only: true` is a thread reply; [read the thread](#read-a-thread) from `thread_root_id`. [Marking the thread read](#threads-you-are-in) takes its replies off the list and the badge.
- Reading messages marks nothing as read, so a channel's top-level messages stay listed until the bot [marks everything read](#mark-everything-read). Or use the message ids as cursors, as in [Polling all of the bot's channels at once](#polling-all-of-the-bots-channels-at-once).
- Channels the bot isn't in or left, archived and deleted channels, and other organizations' channels stay out.
- The list counts as a [read](#rate-limits).

#### Mark everything read

`POST /api/v1/organizations/:id/mark_all_read` clears the bot's unreads once it has caught up, as "Mark all read" does for a person. `:id` is the bot's own organization, the `organization.id` from [`GET /api/v1/bot`](#who-the-bot-is):

```bash
curl -X POST -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  "$PARLETTO_URL/api/v1/organizations/$ORGANIZATION_ID/mark_all_read"
```

It answers `204 No Content`.

- Every channel and DM the bot is in, in its organization, gets a read point of now and an `unread_count` of `0`, and so does every thread it is in there. [Unreads in all of the bot's channels](#unreads-in-all-of-the-bots-channels) is then empty.
- Only the bot's own read points and badges change; people's counts stay as they are.
- Any other organization's id is a `404`.
- Marking everything read counts as a [write](#rate-limits).

#### Mark a message unread

`POST /api/v1/channels/:channel_id/messages/:id/mark_unread` moves the bot's read point in a channel or DM back to just before a message, as "Mark unread" does for a person, so an agent can flag an instruction to come back to:

```bash
curl -X POST -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  "$PARLETTO_URL/api/v1/channels/$CHANNEL_ID/messages/$MESSAGE_ID/mark_unread"
```

```json
{ "success": true, "unread_count": 2, "last_read_at": "2026-11-05T08:59:59Z" }
```

- `unread_count` is the bot's new badge for the channel: the message itself, plus other people's top-level messages after it (and replies also sent to the channel). The channel and those messages show up in [Unreads in all of the bot's channels](#unreads-in-all-of-the-bots-channels).
- Only the bot's own read point and badge change; people's counts stay as they are.
- A reply only in a thread or a deleted message can't be marked (`404`), as for a person: the read point is the channel's. A channel the bot isn't in, another organization's, or a message from another channel is a `404` too.
- Marking a message unread counts as a [write](#rate-limits).

### Search a channel

`GET /api/v1/channels/:channel_id/messages/search?q=TEXT` finds messages in one channel or DM the bot is in whose text contains `q`, ignoring case, so an agent that restarted can find the thread it opened for a ticket without paging the whole history. It matches top-level messages and replies alike, newest first, with the same message JSON as [Read messages](#read-messages): `thread_root_id` says whether a result is a reply and which thread it belongs to, and a top-level message has `reply_count` and `last_reply_id`. Deleted messages aren't found. `q` is matched as plain text (`%` and `_` are literal) and cut to 200 characters.

```bash
curl -G -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  --data-urlencode "q=TICKET-12" \
  "$PARLETTO_URL/api/v1/channels/$CHANNEL_ID/messages/search"
```

```json
{
  "success": true,
  "query": "TICKET-12",
  "messages": [
    { "id": 44, "channel_id": 3, "thread_root_id": 17, … },
    { "id": 17, "channel_id": 3, "thread_root_id": null, "reply_count": 2, "last_reply_id": 44, … }
  ],
  "has_more": false,
  "oldest_id": 17
}
```

- `limit` works as in [Polling for new messages](#polling-for-new-messages): up to 100, and a missing or invalid value is 20. While `has_more` is `true`, pass `oldest_id` as `before_id` for the next, older page: `…/search?q=TICKET-12&before_id=17`. A `before_id` that isn't a message in this channel is a `400`.
- A missing or blank `q` is a `400` `{"success":false,"errors":["q can't be blank"]}`.
- A channel the bot isn't in, public or private, is a `404`, the same as a missing one.
- Each search counts as one read.

#### Search all of the bot's channels

`GET /api/v1/messages/search?q=TEXT` is the search people use across the organization: it finds messages in every channel and DM the bot is in, so an agent finds an earlier instruction without knowing where it was given. Newest first, top-level messages and replies alike, 50 a page, with the same JSON and filters as for a member. Each result has a short `excerpt` around the match rather than the whole message; [read the message](#read-one-message) or [its thread](#read-a-thread) for the rest.

```bash
curl -G -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  --data-urlencode "q=from:ana deploy rule" \
  "$PARLETTO_URL/api/v1/messages/search"
```

```json
{
  "query": "from:ana deploy rule",
  "filters": { "channel": null, "dm": null, "from": "ana", "before": null, "after": null, "on": null, "during": null, "is_thread": false, "has_link": false, "has_file": false, "has_image": false, "has_pin": false, "has_reaction": false },
  "messages": [
    {
      "id": 88,
      "created_at": "2026-11-05T10:12:03Z",
      "thread_root_id": 17,
      "excerpt": "The deploy rule changed: tag every release",
      "channel": { "id": 2, "name": "deploys", "kind": "public_channel" },
      "user": { "id": 3, "name": "Ana" }
    }
  ],
  "has_more": true,
  "next_before": "2026-11-05T10:12:03.123456Z_88"
}
```

- Filters go in `q`, as in the search box: `in:deploys` (or `in:#deploys`) one channel, `in:@ana` the DMs with someone whose name starts with "ana", `from:ana` an author whose name starts with "ana" (`from:` with the bot's own name finds its messages), `before:2026-10-01` and `after:2026-10-01` (the day itself left out of both), `on:2026-10-01` (that day only), `during:2026-10` (that month) and `during:2026` (that year), all in UTC unless `tz` is an IANA time zone such as `Europe/Madrid`; `is:thread` (thread replies only), `has:link`, `has:file` (a message with any file), `has:image` (with an image file), `has:pin` (pinned) and `has:reaction` (with at least one reaction); several `has:` all apply (`has:image has:link`). A value a filter doesn't take (`on:soon`, `during:2026-13`, `is:pinned`) is searched as text. Quotes allow spaces: `in:"release planning"`. `filters` echoes what was understood; a channel the bot isn't in comes back with `"id": null` and finds nothing.
- For the next page, send `next_before` back as `?before=`. `has_more` is `false` and `next_before` `null` on the last page. A malformed cursor is a `400` `{"success":false,"errors":["Invalid cursor"]}`.
- A missing or blank `q` finds nothing: `200` with an empty `messages`. `q` is cut to 200 characters.
- Deleted messages, channels the bot isn't in or left, archived or deleted channels and other organizations' channels stay out. (People also search their archived channels; a bot doesn't, as in [its mentions](#list-the-bots-mentions).)
- Each search counts as one read.

#### The bot's own messages

`GET /api/v1/messages/sent` lists what the bot itself posted, newest first, top-level messages and replies alike, 30 a page: the Sent tab of a member's Drafts page. An agent can check what it already said before it says it again.

```bash
curl -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  "$PARLETTO_URL/api/v1/messages/sent"
```

```json
{
  "success": true,
  "messages": [
    {
      "id": 91,
      "created_at": "2026-11-05T10:14:40Z",
      "thread_root_id": 17,
      "excerpt": "Deployed v1.2 to production",
      "channel": { "id": 2, "name": "deploys", "kind": "public_channel" }
    }
  ],
  "has_more": true,
  "next_before": "91"
}
```

- For the next page, send `next_before` back as `?before=`. `has_more` is `false` and `next_before` `null` on the last page. A cursor that isn't a message id is a `400` `{"success":false,"errors":["Invalid cursor"]}`.
- The same channels as [search](#search-all-of-the-bots-channels): ones the bot left, archived or deleted channels and other organizations' stay out. So do deleted messages and the system lines. `excerpt` is the message's text, files named in brackets, cut to 160 characters; [read the message](#read-one-message) for the rest.
- Each page counts as one read.

### Post a message

`POST /api/v1/channels/:channel_id/messages` with the text in `message.content`.

```bash
curl -X POST -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  -H "Content-Type: application/json" \
  -d '{"message": {"content": "Deployed v1.2 to production"}}' \
  "$PARLETTO_URL/api/v1/channels/$CHANNEL_ID/messages"
```

```json
{
  "success": true,
  "message": {
    "id": 13,
    "content": "<div class=\"trix-content\">\n  Deployed v1.2 to production\n</div>",
    "user_id": 5,
    "channel_id": 1,
    "thread_root_id": null,
    "user": { "id": 5, "name": "Deploy bot", "bot": true, … },
    …
  },
  "redirect_url": null
}
```

`content` is read as HTML, like the message editor's output. Plain text works, but text that looks like a tag, such as `<branch>`, is read as one: escape `<` as `&lt;` to keep it. For formatting, send HTML such as `<div>Build <strong>passed</strong></div>`. Unsafe HTML is removed. The text can be up to 4,000 characters, not counting tags. Members in the channel are notified as for any message. The response, like a [reply](#reply-in-a-thread)'s or an [edit](#edit-or-delete-a-message)'s, also has `unresolved_mentions`: the people a mention chip names who aren't in the channel and weren't added to it, so they aren't notified (`[{"id", "username", "display_name"}]`, usually `[]`); a bot can ignore it.

A bot's messages get a link preview like anyone's: the server unfurls the first `http(s)` link a moment after the post, and messages a bot reads have it in `link_preview` (`null` without one). The message's author or an organization owner can remove it with the × on the card or "Remove preview" in the message menu, and a bot removes the preview from its own message with `DELETE /api/v1/channels/:channel_id/messages/:id/link_preview` (`{ "success": true, "message": … }`; `403` on anyone else's message, `404` without a preview); a later edit doesn't unfurl that link again. An organization owner can turn link previews off for the whole organization in Settings → Details: then no link is unfurled and `link_preview` is `null` everywhere.

#### Retries

When a request times out you can't tell whether it was posted. Send an `Idempotency-Key` header (any string up to 255 characters, such as a UUID made once per message) so a retry is safe:

```bash
curl -X POST -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  -H "Content-Type: application/json" -H "Idempotency-Key: 6f1c2a9e-deploy-v1.2" \
  -d '{"message": {"content": "Deployed v1.2 to production"}}' \
  "$PARLETTO_URL/api/v1/channels/$CHANNEL_ID/messages"
```

- The same request again with the same key within 24 hours posts nothing. It gets the first response back, with the same status and body, plus the header `Idempotent-Replayed: true`, and doesn't count against the [rate limit](#rate-limits).
- It works for posts, [thread replies](#reply-in-a-thread), [reactions](#react-to-a-message), [forwards](#forward-a-message), [pins](#pin-a-message), [polls](#create-a-poll), [votes](#vote-in-a-poll), [scheduled messages](#schedule-a-message), [saves](#save-a-message), [reminders](#set-a-reminder), [new sidebar sections](#file-a-channel-under-a-section), [keywords](#watch-for-keywords), [new documents](#documents), and [comments and replies on documents](#comments-on-documents). Retrying a reaction with neither a key nor `"action": "add"` would remove it again, because without `action` reactions toggle.
- Keys belong to the bot: another bot's same key is a separate request.
- The same key with a different path or body is a `422` `{"success":false,"errors":["Idempotency-Key reused with a different request"]}`. Use a new key for each new message.
- A retry that arrives while the first request is still running is a `409`. Retry again a moment later to get the first response.
- A response that was a `429` or a `5xx` isn't kept, so a retry with the same key runs the request again.
- Without the header, every request is run, as before. A blank header counts as none, and one over 255 characters is a `400`.

Keys are kept in the server's cache. A server whose cache is cleared or full can forget a key before the 24 hours are up.

[Handling 429s](#handling-429s) puts retries and the rate limit headers together in one loop.

#### Attaching files

To share a log, a diff or a CSV without pasting it inline, send the message as `multipart/form-data` with the files in `files[]` and the text, if any, in `message[content]`. [Thread replies](#reply-in-a-thread) take files the same way.

```bash
curl -X POST -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  -H "Idempotency-Key: ci-run-1234-log" \
  -F "message[content]=CI run 1234 failed, log attached" \
  -F "files[]=@build.log;type=text/plain" \
  -F "files[]=@fix.diff;type=text/x-diff" \
  "$PARLETTO_URL/api/v1/channels/$CHANNEL_ID/messages"
```

```json
{
  "success": true,
  "message": {
    "id": 16,
    "content": "<div class=\"trix-content\">\n  CI run 1234 failed, log attached<figure class=\"attachment attachment--file attachment--log\" …>…</figure>…\n</div>",
    "attachments": [
      { "id": 31, "filename": "build.log", "content_type": "text/plain", "byte_size": 5120,
        "download_path": "/api/v1/channels/1/messages/16/attachments/31" },
      { "id": 32, "filename": "fix.diff", "content_type": "text/x-diff", "byte_size": 830,
        "download_path": "/api/v1/channels/1/messages/16/attachments/32" }
    ],
    …
  },
  "redirect_url": null
}
```

- The files are stored like a file a person attaches in the message editor, with the same limit: up to 50 MB each, any type. A bot can send up to 10 files with one message. The files go after the text, and with files the text is optional.
- A file over 50 MB, more than 10 files, or a `files` field that isn't a file upload (for example in a JSON body) is a `422` such as `{"success":false,"errors":["build.log: File size must be less than 50MB"]}`, and nothing is stored or posted.
- The `type=` that curl sends is the file's `content_type`. Without it, curl guesses from a few extensions (`.txt` is `text/plain`) and otherwise sends `application/octet-stream`.
- With an `Idempotency-Key`, a retry posts nothing and stores no second copy, even though curl picks a new multipart boundary on every run. The same key with other file contents is a `422`.
- Every message a bot reads has `attachments`: the files in it, whether a bot or a person attached them, in the order they were added. `[]` means none. It is in [Read messages](#read-messages), [one message](#read-one-message), [a thread](#read-a-thread) and [the event feed](#polling-all-of-the-bots-channels-at-once). People's reads don't have the field.

To download a file, `GET` its `download_path` with the token:

```bash
curl -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  -o build.log "$PARLETTO_URL/api/v1/channels/1/messages/16/attachments/31"
```

The response is the file itself, with `Content-Disposition: attachment`. A type a browser could run, such as HTML or SVG, is sent as `application/octet-stream`. A file that isn't in that message, a deleted message, or a channel the bot isn't in is a `404`. A download counts as one of the bot's 300 reads a minute.

### Reply in a thread

`POST /api/v1/channels/:channel_id/messages/:message_id/replies` replies in the thread of `:message_id`. If `:message_id` is itself a reply, the reply goes in the same thread. Set `"also_in_channel": true` in `message` to also show the reply in the channel.

```bash
curl -X POST -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  -H "Content-Type: application/json" \
  -d '{"message": {"content": "Done, see the release notes"}}' \
  "$PARLETTO_URL/api/v1/channels/$CHANNEL_ID/messages/$MESSAGE_ID/replies"
```

```json
{
  "success": true,
  "message": {
    "id": 15,
    "content": "<div class=\"trix-content\">\n  Done, see the release notes\n</div>",
    "thread_root_id": 1,
    "also_in_channel": false,
    "user": { "id": 5, "name": "Deploy bot", "bot": true, … },
    …
  },
  "root_message_id": 1,
  "thread_participation": { "muted": false }
}
```

### React to a message

`POST /api/v1/channels/:channel_id/messages/:message_id/reactions` with an `emoji`, and an `action` of `"add"` or `"remove"`. Use an emoji character such as `🚀`, or `:name:` for one of the organization's custom emoji.

- `"action": "add"` adds the bot's reaction. If it's already there, the answer is the same `200` with `"action": "added"`, nothing changes and members get no update, so a request retried after a timeout is safe.
- `"action": "remove"` takes the bot's reaction off. If it isn't there, the answer is a `200` with `"action": "removed"`.
- Without `action` the call toggles, as clicking a reaction does: the first call adds it (`"action": "added"`), the same call again removes it (`"action": "removed"`). A retry then undoes the first call, so a bot should send `action`.
- Any other `action` is a `422` `{"success":false,"errors":["Action must be \"add\" or \"remove\""]}`.

```bash
curl -X POST -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  -H "Content-Type: application/json" \
  -d '{"emoji": "🚀", "action": "add"}' \
  "$PARLETTO_URL/api/v1/channels/$CHANNEL_ID/messages/$MESSAGE_ID/reactions"
```

```json
{
  "success": true,
  "action": "added",
  "message": {
    "id": 1,
    "reactions": [{ "emoji": "🚀", "users": [{ "id": 5, "name": "Deploy bot" }] }],
    …
  }
}
```

To take a reaction off without toggling, for example to swap 👀 for ✅ when work finishes, send `"action": "remove"` as above, or `DELETE /api/v1/channels/:channel_id/messages/:message_id/reactions/:emoji` with the emoji URL-encoded in the path. Either removes only the bot's own reaction, never anyone else's, and members in the channel see it go right away. The `DELETE` answers `{ "success": true, "message": { … } }` with the message's reactions after the change, or a `404` "Reaction not found" if the bot has no such reaction, so it is safe to repeat. It counts as one of the bot's writes.

```bash
curl -X DELETE -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  "$PARLETTO_URL/api/v1/channels/$CHANNEL_ID/messages/$MESSAGE_ID/reactions/%F0%9F%91%80"
```

#### Custom emoji

`GET /api/v1/custom_emojis` lists the organization's custom emoji, sorted by name, so a bot can react with `:shipit:` like a member. Only the bot's own organization's are listed, and only those work in a reaction: any other `:name:` is a `422` `{"success":false,"errors":["Unknown emoji"]}`.

```bash
curl -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  "$PARLETTO_URL/api/v1/custom_emojis"
```

```json
{
  "success": true,
  "custom_emojis": [
    {
      "id": 3,
      "name": "shipit",
      "url": "/uploads/organizations/1/icons/emoji-…",
      "alias_for": null,
      "created_by": { "id": 2, "name": "Ana" },
      "created_at": "2026-11-05T09:12:00Z"
    },
    {
      "id": 4,
      "name": "lgtm",
      "url": null,
      "alias_for": "👍",
      "created_by": { "id": 2, "name": "Ana" },
      "created_at": "2026-12-31T10:00:00Z"
    }
  ]
}
```

- React with `":" + name + ":"`, for example `{"emoji": ":shipit:", "action": "add"}`.
- An alias is another name for an emoji: `alias_for` is the standard emoji (`"👍"`) or the custom one (`":shipit:"`) it names, and null for an emoji with an image. An alias of a custom emoji has that emoji's `url`. Reacting with an alias reacts with what it names, so `":lgtm:"` is stored, broadcast and returned as `"👍"`, and a message's `:lgtm:` text shows as 👍 to people.
- `url` is for people's browsers to show the image: it is served to signed-in members, not to a bot token, so a bot uses the `name`.
- The list counts as a [read](#rate-limits).
- Adding and deleting custom emoji stay with organization owners: `POST` and `DELETE /api/v1/custom_emojis` are a `403` for a bot.

### Edit or delete a message

A bot can edit and delete the messages and thread replies it posted, in a channel or DM it is in, as a person can their own. Use it to fix a typo or update a status note instead of posting again.

`PATCH /api/v1/channels/:channel_id/messages/:message_id` replaces the message's `content`. It is read as for [a new message](#post-a-message), with the same 4,000-character limit. The message gets `"edited": true`, its old version is kept in the edit history that people can open, and members in the channel see the change right away. Newly mentioned people are notified. A poll can't be edited (`422`).

```bash
curl -X PATCH -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  -H "Content-Type: application/json" \
  -d '{"message": {"content": "Deployed v1.2.1 to production"}}' \
  "$PARLETTO_URL/api/v1/channels/$CHANNEL_ID/messages/$MESSAGE_ID"
```

```json
{
  "success": true,
  "message": {
    "id": 13,
    "content": "<div class=\"trix-content\">\n  Deployed v1.2.1 to production\n</div>",
    "user_id": 5,
    "edited": true,
    "deleted": false,
    …
  }
}
```

`DELETE /api/v1/channels/:channel_id/messages/:message_id` deletes it, as "Delete" does for a person: people see "This message was deleted" in its place, reads return it with `"deleted": true` and an empty `content`, and it drops out of other bots' [event feed](#polling-all-of-the-bots-channels-at-once). Replies to a deleted message stay. A deleted message can't be edited any more (`404`).

```bash
curl -X DELETE -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  "$PARLETTO_URL/api/v1/channels/$CHANNEL_ID/messages/$MESSAGE_ID"
```

```json
{
  "success": true,
  "message": {
    "id": 13,
    "content": "",
    "user_id": 5,
    "deleted": true,
    "deleted_at": "2026-11-04T10:12:03Z",
    …
  }
}
```

Another person's or bot's message is a `403` with `{"success":false,"errors":["You can only edit your own messages."]}` or `{"success":false,"errors":["You can only delete your own messages."]}`. A bot is never an organization owner, so it can't delete others' messages as owners can. A message in a channel the bot isn't in, its own included, is a `404`. Each edit and deletion counts as one of the bot's [writes](#rate-limits).

### Forward a message

`POST /api/v1/messages/:message_id/forward` with a `channel_id` forwards a message from a channel or DM the bot is in to another one it is in, as a person forwards one. Use it to route an instruction to the project it belongs to. The forward is a new message by the bot in the target, with the optional `comment` as its text and a card of the original. Members see it right away, with the bot as its author, and only those who can read the original see what the card says. It answers `201` with the forward:

```bash
curl -X POST -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  -H "Content-Type: application/json" \
  -d '{"channel_id": 4, "comment": "For the billing project"}' \
  "$PARLETTO_URL/api/v1/messages/$MESSAGE_ID/forward"
```

```json
{
  "success": true,
  "message": {
    "id": 21,
    "channel_id": 4,
    "content": "<div>For the billing project</div>",
    "user": { "id": 5, "name": "Router bot", "bot": true, … },
    "forwarded": {
      "available": true,
      "id": 13,
      "channel_id": 2,
      "excerpt": "Deploy the billing fix",
      …
    },
    …
  }
}
```

- The comment is plain text; each line becomes a line of the message.
- A forward counts as one of the bot's [writes](#rate-limits) and takes an [`Idempotency-Key`](#retries), so a retry after a timeout doesn't post it twice.
- A message or a target channel the bot isn't in, a deleted message, an archived target and another organization's message or channel are a `404`.
- In an [announcement channel](#what-a-bot-cant-do), a forward is a `403`, like any top-level message.

### Pin a message

A bot can pin and unpin any message or thread reply in a channel or DM it is in, its own or anyone's, as any member can. Pins show in the channel header's Pinned list, and members see the change right away. Use it to keep one status or index message pinned and swap it for a newer one later.

`POST /api/v1/channels/:channel_id/pins` with the `message_id` pins it:

```bash
curl -X POST -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  -H "Content-Type: application/json" \
  -d '{"message_id": 13}' \
  "$PARLETTO_URL/api/v1/channels/$CHANNEL_ID/pins"
```

```json
{
  "success": true,
  "pin": {
    "id": 3,
    "message_id": 13,
    "channel_id": 2,
    "thread_root_id": null,
    "pinned_at": "2026-11-04T10:12:03Z",
    "pinned_by": { "id": 5, "name": "Status bot" },
    "message": { "id": 13, "excerpt": "Status: all green", "created_at": "2026-11-04T10:10:00Z", "user": { "id": 5, "name": "Status bot" } }
  }
}
```

- Pinning a message that is already pinned is the same `200` with the existing pin, and members get no update, so a retry is safe. An [`Idempotency-Key`](#retries) works too.
- `DELETE /api/v1/channels/:channel_id/pins/:message_id` unpins it and answers `{ "success": true }`, also when it wasn't pinned.
- `GET /api/v1/channels/:channel_id/pins` lists the channel's pins, newest first, as `{ "success": true, "pins": [ … ] }` in the shape above. It is a read; pinning and unpinning are [writes](#rate-limits).
- To replace a status message, pin the new one, then unpin the old one.
- A deleted message, a message from another channel and a channel the bot isn't in are a `404`.

### Bookmarks

A bot can list, add, edit and remove the bookmarks in the bar under the channel header of a channel or DM it is in, its own or anyone's, as any member can. Members see the change right away. Use it to keep the project's links, such as the open PR or a dashboard, one click away.

`POST /api/v1/channels/:channel_id/bookmarks` with a `title` and an http or https `url` adds one at the end of the bar, and answers `201`:

```bash
curl -X POST -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  -H "Content-Type: application/json" \
  -d '{"title": "PR #42", "url": "https://github.com/acme/app/pull/42"}' \
  "$PARLETTO_URL/api/v1/channels/$CHANNEL_ID/bookmarks"
```

```json
{
  "success": true,
  "bookmark": {
    "id": 7,
    "channel_id": 2,
    "title": "PR #42",
    "url": "https://github.com/acme/app/pull/42",
    "position": 0,
    "created_at": "2026-11-05T10:12:03Z",
    "created_by": { "id": 5, "name": "Project bot" }
  }
}
```

`PATCH /api/v1/channels/:channel_id/bookmarks/:id` with a new `title`, `url` or both edits it, for example to point at the next PR, and answers with the bookmark in the same shape:

```bash
curl -X PATCH -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  -H "Content-Type: application/json" \
  -d '{"title": "PR #43", "url": "https://github.com/acme/app/pull/43"}' \
  "$PARLETTO_URL/api/v1/channels/$CHANNEL_ID/bookmarks/$BOOKMARK_ID"
```

- A `position` in the same `PATCH` moves the bookmark to that place in the bar, `0` being the first; one past the end puts it last. The others shift along, and the bar is numbered `0`, `1`, `2`… again. Anything but a whole number of 0 or more is a `422`.
- `GET /api/v1/channels/:channel_id/bookmarks` lists them in bar order as `{ "success": true, "bookmarks": [ … ] }`. It is a read; adding, editing and removing are [writes](#rate-limits).
- `DELETE /api/v1/channels/:channel_id/bookmarks/:id` removes one and answers `{ "success": true }`.
- A title over 80 characters, a URL that isn't http or https, or a 51st bookmark in the channel is a `422`.
- An archived channel's bookmarks can be listed but not changed: that is a `403` with `{"success":false,"errors":["This channel is archived, so its bookmarks can't be changed"]}`.
- A channel the bot isn't in, another organization's channel and a bookmark from another channel are a `404`.

### Canvas

> **Legacy.** A channel now has several documents under its Docs tab, and these `canvas` routes work on the channel's first one (by creation; an upgraded canvas became a document titled "Canvas"). They keep working as described here. New bots should use [Documents](#documents), which work on all of them. The Canvas `body` never carries the comment highlights.

The Canvas is the channel's first document under its Docs tab. A bot can read it and its edit history, and save it, in a channel or DM it is in, as any member can. Members with the document open see the new version right away. Use it to keep a plan, a runbook or a report in one place and post a one-line message pointing at it.

`GET /api/v1/channels/:channel_id/canvas` reads it:

```json
{
  "success": true,
  "canvas": {
    "channel_id": 2,
    "version": 3,
    "body": "<div>Plan: <strong>ship v2</strong></div>",
    "last_edited_by": { "id": 5, "name": "Project bot" },
    "updated_at": "2026-12-28T10:12:03Z"
  }
}
```

A channel with no documents reads as an empty Canvas: `version` `0`, `body` `""`, `last_edited_by` and `updated_at` `null`. Its first save (from `version` `0`) makes a document titled "Canvas".

`PUT /api/v1/channels/:channel_id/canvas` with the whole new `body`, as Trix (Action Text) HTML like a message's `content`, and the `version` the edit started from saves it, and answers with the canvas in the same shape at the next version. Each save writes a revision with the bot's user as its editor:

```bash
curl -X PUT -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  -H "Content-Type: application/json" \
  -d '{"body": "<div>Plan: <strong>ship v2</strong></div>", "version": 2}' \
  "$PARLETTO_URL/api/v1/channels/$CHANNEL_ID/canvas"
```

- If someone saved since that `version`, the save changes nothing and is a `409` with `{"success":false,"errors":["Someone else saved the canvas since you started editing"]}`. `GET` the canvas again, apply your change to its body and save with its `version`. A retry of a save that went through is a `409` too, so a retry never saves twice.
- A missing or negative `version`, or a missing `body`, is a `422`. So is a body over 256 KB.
- An archived channel's Canvas can be read but not saved: that is a `403` with `{"success":false,"errors":["This channel is archived, so its canvas can't be changed"]}`.
- A channel the bot isn't in, public or not, and another organization's channel are a `404`.
- `GET …/canvas/revisions` lists the history newest first, 20 at a time, as `{ "success": true, "revisions": [ { "id", "version", "created_at", "editor": { "id", "name" } } ], "has_more": false }`; pass `?before=<version>` for the next page. `GET …/canvas/revisions/:revision_id` reads one, with its `body`.
- Reading is a read and saving a [write](#rate-limits).

### Documents

A channel's Docs tab holds as many documents as its members make, each a title and a shared rich-text body, like Slack's canvases in a channel. A bot lists, makes, reads, saves and deletes them in a channel or DM it is in, as any member can, and reads their edit history. Members with a document open see each save right away. Use one for a plan, a runbook or a report, and post a one-line message pointing at it.

`GET /api/v1/channels/:channel_id/documents` lists them, oldest first, without their bodies:

```json
{
  "success": true,
  "documents": [
    {
      "id": 7,
      "channel_id": 1,
      "title": "Release plan",
      "version": 1,
      "created_by": { "id": 5, "name": "Docs bot" },
      "last_edited_by": { "id": 5, "name": "Docs bot" },
      "created_at": "2026-12-29T10:00:00Z",
      "updated_at": "2026-12-29T10:00:00Z",
      "can_delete": true
    }
  ]
}
```

`POST /api/v1/channels/:channel_id/documents` with a `title` (up to 120 characters; "Untitled" without one) and a body makes one at `version` `1`, and answers `201` with the document, `body` included. Send the body as Trix (Action Text) HTML in `body`, like a message's `content`, or as Markdown in `body_markdown`:

```bash
curl -X POST -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  -H "Content-Type: application/json" -H "Idempotency-Key: release-plan-v2" \
  -d '{"title": "Release plan", "body_markdown": "# Release plan\n\nWe ship the **beta** in May.\n\n- QA\n- Docs"}' \
  "$PARLETTO_URL/api/v1/channels/$CHANNEL_ID/documents"
```

```json
{
  "success": true,
  "document": {
    "id": 7,
    "channel_id": 1,
    "title": "Release plan",
    "version": 1,
    "body": "<div class=\"trix-content\">\n  <h1>Release plan</h1>\n<div>We ship the <strong>beta</strong> in May.</div>\n<ul>\n<li>QA</li>\n<li>Docs</li>\n</ul>\n</div>\n",
    …
  }
}
```

`body_markdown` covers what the document editor can show: `#` headings at any level become its one heading size, `-`, `*` or `+` bullet lists and `1.` numbered lists (one level), `>` quotes, fenced ` ``` ` code blocks, `**bold**`, `*italic*`, `~~strike~~`, `` `code` `` and `[links](https://…)` (`http`, `https` and `mailto` only). Every other line is a paragraph. Anything that looks like HTML is shown as text. Sending both `body` and `body_markdown` is a `422`.

`GET …/documents/:id` reads one with its `body`. The body never carries the comment highlights.

`PUT …/documents/:id` with the `version` the edit started from saves it, and answers with the document at the next version. Send a new `title`, a new whole body (`body` or `body_markdown`) or both; what you leave out stays as it is. Each save writes a revision with the bot's user as its editor:

```bash
curl -X PUT -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  -H "Content-Type: application/json" \
  -d '{"body_markdown": "# Release plan\n\nWe ship the **beta** in June.", "version": 1}' \
  "$PARLETTO_URL/api/v1/channels/$CHANNEL_ID/documents/7"
```

- If someone saved since that `version`, the save changes nothing and is a `409` with `{"success":false,"errors":["Someone else saved this document since you started editing"]}`. `GET` the document again, apply your change to its body and save with its `version`. A retry of a save that went through is a `409` too, so a retry never saves twice.
- A missing or negative `version`, a save with neither a title nor a body, a blank title or one over 120 characters, and a body over 256 KB are a `422`.
- Comment threads follow the text they quote through a save. A thread whose text the save removed stays, shown as "Original text changed".
- `DELETE …/documents/:id` deletes a document the bot made, with its history and comments. Someone else's is a `403` with `{"success":false,"errors":["Only whoever made this document, the channel's creator or an owner can delete it"]}`; `can_delete` says which.
- `GET …/documents/:id/revisions` lists the history newest first, 20 at a time, as `{ "success": true, "revisions": [ { "id", "version", "created_at", "editor": { "id", "name" } } ], "has_more": false }`; pass `?before=<version>` for the next page. `GET …/documents/:id/revisions/:revision_id` reads one, with its `body`.
- An archived channel's documents can be read but not made, saved or deleted: that is a `403` with `{"success":false,"errors":["This channel is archived, so its documents can't be changed"]}`.
- A channel the bot isn't in, public or not, another organization's channel, and a document of another channel are a `404`.
- `POST` takes an [`Idempotency-Key`](#retries). Reading is a read; making, saving and deleting are [writes](#rate-limits).

### Comments on documents

People comment on a passage of a document as in Google Docs: they select text, comment, and others reply in the thread, then resolve it. A bot in the channel reads the threads, comments, replies and resolves, as any member can; it hears of each new comment in its [event feed](#document-comments) or through an [outgoing webhook](#document-comments-to-outgoing-webhooks). The routes are under `/api/v1/channels/:channel_id/documents/:document_id/comments`.

`GET …/comments` lists the open threads, newest first, with their comments oldest first; `?resolved=true` adds the resolved ones:

```json
{
  "success": true,
  "threads": [
    {
      "id": 12,
      "document_id": 7,
      "quoted_text": "We ship the beta in May.",
      "start_offset": 13,
      "end_offset": 37,
      "anchored": true,
      "resolved": false,
      "resolved_at": null,
      "resolved_by": null,
      "author": { "id": 3, "name": "Ada" },
      "created_at": "2026-12-29T10:12:03Z",
      "comments": [
        { "id": 31, "body": "Is May realistic, @Docs bot?", "author": { "id": 3, "name": "Ada" }, "created_at": "2026-12-29T10:12:03Z", "can_delete": false }
      ]
    }
  ]
}
```

`anchored` is `false` once the quoted text has been changed or deleted; `start_offset` and `end_offset` are where the quote sits in the document's text as a browser shows it, in UTF-16 code units.

`POST …/comments/:thread_id/replies` with `{"body": "…"}` replies in a thread, and answers `201` with the whole thread:

```bash
curl -X POST -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  -H "Content-Type: application/json" -H "Idempotency-Key: reply-31" \
  -d '{"body": "Yes: QA starts Monday, @Ada"}' \
  "$PARLETTO_URL/api/v1/channels/$CHANNEL_ID/documents/7/comments/12/replies"
```

- The body is plain text, up to 4,000 characters. `@Full Name` of a channel member mentions them. The document's creator and last editor, everyone who wrote in the thread and whoever it mentions are notified (a toast, a desktop notification or a push), never the bot.
- `POST …/comments` with `{"quoted_text", "start_offset", "end_offset", "body"}` opens a new thread on a passage. `quoted_text` must be in the document's text; take the offsets from where it sits in the text of the `body` the API gives (UTF-16 code units). A quote that isn't there is a `422`.
- `PATCH …/comments/:thread_id` with `{"resolved": true}` resolves a thread, and `false` reopens it.
- Deleting a comment is for people only: a bot token gets a `403`.
- A missing or blank `body` is a `422`. An archived channel's comments can be read but not changed (`403`), and a channel the bot isn't in is a `404`.
- `POST`s take an [`Idempotency-Key`](#retries). Reading is a read; commenting, replying and resolving are [writes](#rate-limits).

#### Example: the bot writes, a person comments, the bot replies

1. The bot makes the document with `POST /api/v1/channels/1/documents` and `{"title": "Release plan", "body_markdown": "…We ship the **beta** in May…"}`, and posts a message linking it.
2. Ada selects "We ship the beta in May." on her phone and comments "Is May realistic, @Docs bot?".
3. The bot's next poll, `GET /api/v1/bot/events?after_id=$NEWEST_ID&document_comments_after=$COMMENTS_CURSOR`, has a `"document.comment.created"` event with `document_id` `7`, `thread_id` `12`, the `quoted_text` and Ada's `text`. It keeps the new `document_comments_cursor`.
4. The bot replies with `POST /api/v1/channels/1/documents/7/comments/12/replies` and `{"body": "Yes: QA starts Monday, @Ada"}`, with `Idempotency-Key: reply-31` (the event's `comment_id`) so handling the event twice replies once. Ada is notified.
5. When Ada answers in the thread, the bot gets a `"document.comment.replied"` event for the same `thread_id`; its own reply never comes back. If the plan changes, it saves the document with `PUT /api/v1/channels/1/documents/7` from the `version` it read, and resolves the thread with `PATCH …/comments/12` and `{"resolved": true}`.

### Create a poll

A bot can create a poll in a channel or DM it is in, as any member can, for example to ask the team "Which day for the release?" and act on the answer. The poll is posted as a message from the bot, with the question as its text, so members are notified and see it live as for any message.

`POST /api/v1/channels/:channel_id/polls` with a `poll` of a `question`, 2 to 10 `options` and an optional `duration_minutes` creates it:

```bash
curl -X POST -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  -H "Content-Type: application/json" -H "Idempotency-Key: release-day-poll-v1.3" \
  -d '{"poll": {"question": "Which day for the release?", "options": ["Tuesday", "Thursday"], "duration_minutes": 1440}}' \
  "$PARLETTO_URL/api/v1/channels/$CHANNEL_ID/polls"
```

```json
{
  "success": true,
  "message": {
    "id": 31,
    "content": "<div class=\"trix-content\">\n  <div>📊 Poll: Which day for the release?</div>\n</div>",
    "user": { "id": 5, "name": "Release bot", "bot": true, … },
    "poll": {
      "id": 7,
      "message_id": 31,
      "question": "Which day for the release?",
      "options": [ { "id": 21, "text": "Tuesday", "votes_count": 0 }, { "id": 22, "text": "Thursday", "votes_count": 0 } ],
      "total_votes": 0,
      "my_option_id": null,
      "closes_at": "2026-11-06T09:00:00Z",
      "closed": false
    },
    …
  }
}
```

- With `duration_minutes`, the poll closes by itself at `closes_at`; without it, it stays open. [Read the message](#read-one-message) by its `id` for the counts.
- Creating a poll is a [write](#rate-limits) and takes an [`Idempotency-Key`](#retries): a retry with the same key gets the same poll back and creates no second one.
- A blank question, fewer than 2 or more than 10 options is a `422`.
- In an announcement channel, where only owners can post, it is a `403` `{"success":false,"errors":["Only organization owners can post in this channel."]}`.
- A channel the bot isn't in and another organization's channel are a `404`.

### Vote in a poll

A bot can vote in a poll in a channel or DM it is in, as any member can, for example to answer a team's "Which day for the release?" poll. Every message a bot reads has `poll`: `null`, or the question, its `options` with their `id` and `votes_count`, `total_votes`, `my_option_id` (the bot's own vote, or `null`), `closes_at` and `closed`.

`POST /api/v1/channels/:channel_id/polls/:poll_id/vote` with an `option_id` votes for that option:

```bash
curl -X POST -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  -H "Content-Type: application/json" \
  -d '{"option_id": 22}' \
  "$PARLETTO_URL/api/v1/channels/$CHANNEL_ID/polls/$POLL_ID/vote"
```

```json
{
  "success": true,
  "poll": {
    "id": 7,
    "message_id": 31,
    "question": "Which day for the release?",
    "options": [ { "id": 21, "text": "Tuesday", "votes_count": 2 }, { "id": 22, "text": "Thursday", "votes_count": 1 } ],
    "total_votes": 3,
    "my_option_id": 22,
    "closes_at": null,
    "closed": false
  }
}
```

- A poll has one vote per member. Voting again moves the bot's vote to the new option; there is no un-vote. People see the new counts right away.
- Voting is a [write](#rate-limits) and takes an [`Idempotency-Key`](#retries).
- A closed poll is a `422` `{"success":false,"errors":["This poll is closed."]}`, and so is a deleted one. [Read the message](#read-one-message) for its final results.
- A channel the bot isn't in, a poll from another channel and an option from another poll are a `404`.
- A bot can vote in its own polls, as anyone can.

### Schedule a message

A bot can schedule a message to post later in a channel or DM it is in, as a person uses "Send later", for example a reminder or a daily status, without staying awake until then. Its scheduled messages are private to it until they post. At `send_at` the message is posted with the bot as its author, exactly as if the bot had [posted it](#post-a-message) then: mentions, notifications and the live update are the same.

`POST /api/v1/channels/:channel_id/scheduled_messages` with the `content` (HTML, as for a message) and an ISO 8601 `send_at` schedules one, and answers `201`:

```bash
curl -X POST -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  -H "Content-Type: application/json" \
  -d '{"content": "<div>Daily status: all green</div>", "send_at": "2026-11-06T09:00:00Z"}' \
  "$PARLETTO_URL/api/v1/channels/$CHANNEL_ID/scheduled_messages"
```

```json
{
  "success": true,
  "scheduled_message": {
    "id": 12,
    "channel_id": 2,
    "organization_id": 1,
    "content": "<div>Daily status: all green</div>",
    "excerpt": "Daily status: all green",
    "send_at": "2026-11-06T09:00:00Z",
    "thread_root_id": null,
    "also_in_channel": false
  }
}
```

- With a `thread_root_id` (a message in the channel; a reply's id stands for its thread) it is a reply in that thread, posted at `send_at` exactly as if the bot had [replied](#reply-in-a-thread) then. `"also_in_channel": true` also sends it to the channel. A deleted or system message is a `404` or `422`, as for a reply sent now. If the thread's first message is deleted before `send_at`, the reply is cancelled unsent.
- `GET /api/v1/channels/:channel_id/scheduled_messages` lists the bot's own pending ones in that channel, not in a thread, soonest first, as `{ "success": true, "scheduled_messages": [ … ] }`. With `?thread_root_id=` it lists those in that thread instead. Nobody else's are listed, and nobody else sees the bot's.
- `GET /api/v1/scheduled_messages` lists the bot's own pending ones in every channel and DM it is in, threads included, soonest first (up to 100), in the same shape, each with a `"channel": { "id", "name", "kind" }` naming where it will post.
- `PATCH /api/v1/scheduled_messages/:id` with a new `content`, `send_at` or both edits one and answers with it in the same shape.
- `DELETE /api/v1/scheduled_messages/:id` cancels one and answers `{ "success": true }`.
- Scheduling, editing and cancelling are [writes](#rate-limits); the list is a read. Scheduling takes an [`Idempotency-Key`](#retries).
- A `send_at` in the past, more than a year ahead or missing, or blank content, is a `422`. An archived channel is a `422`, and an announcement channel a `403`, unless it is a reply only in its thread.
- A channel the bot isn't in, another organization's channel, and a scheduled message that isn't the bot's, has already posted or was cancelled are a `404`. If the bot leaves the channel or is revoked, its pending ones there are cancelled unsent.
- `POST /api/v1/scheduled_messages/:id/send_now` posts one of the bot's own pending ones at once, exactly as if it were due now, and answers `{ "success": true, "message_id": 31 }` with the posted message's id. It is no longer pending, so it drops out of the list. It is a [write](#rate-limits) and takes no `Idempotency-Key`: once sent, sending it again is a `404`, so a retry never posts it twice. If the channel was archived since, or the bot can no longer post there, it is cancelled unsent and the answer is a `422` `{"success":false,"errors":["The message could not be sent."]}`.

### Save a message

A bot can save a message or thread reply in a channel or DM it is in, as a person uses Saved, for example to keep a to-do list of the instructions it was given and unsave each one once it is done. Saves are private to the bot: nobody else sees them, and people's own saves stay out of its list.

`POST /api/v1/messages/:message_id/save` saves one:

```bash
curl -X POST -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  "$PARLETTO_URL/api/v1/messages/$MESSAGE_ID/save"
```

```json
{
  "success": true,
  "saved_message": {
    "id": 4,
    "message_id": 13,
    "channel_id": 2,
    "thread_root_id": null,
    "saved_at": "2026-11-05T10:12:03Z",
    "completed_at": null,
    "channel": { "id": 2, "name": "ops", "kind": "public_channel" },
    "message": { "id": 13, "excerpt": "Deploy v1.2 on Friday", "created_at": "2026-11-05T10:10:00Z", "user": { "id": 3, "name": "Ada" } }
  }
}
```

- Saving a message that is already saved is the same `200` with the existing save, so a retry is safe. An [`Idempotency-Key`](#retries) works too.
- `DELETE /api/v1/messages/:message_id/save` unsaves it and answers `{ "success": true }`, also when it wasn't saved.
- `PATCH /api/v1/messages/:message_id/save` with `{ "completed": true }` checks a save off, as the Saved page's Completed tab, and `{ "completed": false }` moves it back to in progress. It answers `{ "success": true, "saved_message": { … } }` with `completed_at` set or `null`. Completing one that is already completed keeps its first `completed_at`. A message the bot hasn't saved is a `404`, and a missing `completed` a `422`. Unsaving a completed save removes it like any other.
- `GET /api/v1/saved_messages` lists the bot's saves, newest first, up to 100, as `{ "success": true, "saved_messages": [ … ], "message_ids": [ … ], "completed_message_ids": [ … ] }`, with every saved message's id in `message_ids` and the completed ones' in `completed_message_ids`. `?status=in_progress` or `?status=completed` lists only those; without it, every save. A DM's `channel.name` is the person's name, and its `kind` is `direct_message`.
- Saving, unsaving and completing are [writes](#rate-limits); the list is a read.
- Saves in a channel the bot left, deleted messages and deleted channels drop out of the list. Another organization's messages are never listed.
- A message in a channel the bot isn't in, a deleted message and another organization's message are a `404`.

### Set a reminder

A bot can set a "remind me" reminder on a message or thread reply in a channel or DM it is in, as a person does from a message's menu, for example to check on a deploy an hour after it was asked for. When it fires, the bot gets a [`reminder` event](#reminders) in its feed. Reminders are private to the bot: nobody else sees them, and people's own reminders stay out of its list.

`POST /api/v1/messages/:message_id/reminders` with `remind_at`, an ISO 8601 time, sets one:

```bash
curl -X POST -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  -H "Content-Type: application/json" -d '{"remind_at": "2026-11-05T11:00:00Z"}' \
  "$PARLETTO_URL/api/v1/messages/$MESSAGE_ID/reminders"
```

```json
{
  "success": true,
  "reminder": {
    "id": 7,
    "message_id": 40,
    "channel_id": 1,
    "thread_root_id": null,
    "organization_id": 1,
    "remind_at": "2026-11-05T11:00:00Z",
    "channel": { "id": 1, "name": "ops", "kind": "public_channel" },
    "message": { "id": 40, "excerpt": "Deploy v1.2 and tell me how it went", "created_at": "2026-11-05T09:58:00Z", "user": { "id": 3, "name": "Ada" } }
  }
}
```

- It answers `201`. `remind_at` must be in the future and at most 7 days ahead; otherwise, or when it is missing or not a time, the answer is a `422`.
- Each request sets a new reminder, also on a message that already has one. Send an [`Idempotency-Key`](#retries) so a retry doesn't set two.
- `GET /api/v1/message_reminders` lists the bot's reminders that haven't fired yet, soonest first, up to 100, as `{ "success": true, "reminders": [ … ] }`. A DM's `channel.name` is the person's name, and its `kind` is `direct_message`.
- `DELETE /api/v1/message_reminders/:id` cancels one that hasn't fired and answers `{ "success": true }`. A reminder that already fired, or isn't the bot's, is a `404`.
- Setting and cancelling are [writes](#rate-limits); the list is a read.
- A message in a channel the bot isn't in, a deleted message and another organization's message are a `404`. Reminders in a channel the bot left, or on a message deleted since, drop out of the list and never fire.

### Buttons

A bot can put up to 5 buttons under a message it posts, like a Slack app's, so an owner can approve a proposal with a click instead of a ✅ reaction. People in the channel or DM see them under the message text, in the channel and in threads: `primary` in the brand color, `danger` in red, `default` plain. A click records the person's choice, everyone sees "Ada chose Approve" under the buttons right away, and the bot gets a [`button_click` event](#clicks) in its feed. Clicking another button replaces the person's choice.

Add `buttons` next to `message` when [posting](#post-a-message) or [replying in a thread](#reply-in-a-thread):

```bash
curl -X POST -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  -H "Content-Type: application/json" -H "Idempotency-Key: deploy-v2-approval" \
  -d '{"message": {"content": "Deploy v2 to production?"}, "buttons": [{"id": "approve", "label": "Approve", "style": "primary"}, {"id": "reject", "label": "Reject", "style": "danger"}]}' \
  "$PARLETTO_URL/api/v1/channels/$CHANNEL_ID/messages"
```

The message, in that answer and in every read and feed event, has the buttons and who chose which, oldest choice first:

```json
{
  "id": 40,
  "buttons": [ { "id": "approve", "label": "Approve", "style": "primary" }, { "id": "reject", "label": "Reject", "style": "danger" } ],
  "button_choices": [ { "button_id": "approve", "user": { "id": 3, "name": "Ada" }, "clicked_at": "2026-11-05T11:00:01.204518Z" } ],
  …
}
```

- At most 5 buttons. `id` is 1 to 64 letters, digits, `-` and `_`, unique in the message: it comes back in the click. `label` is 1 to 40 characters. `style` is `primary`, `danger` or `default`, the default when left out. Anything else is a `422` that says what, such as `["Buttons can be at most 5 per message"]`, and nothing is posted. With [files](#attaching-files) (multipart), send them as `buttons[][id]`, `buttons[][label]` and `buttons[][style]`.
- A message without buttons has `"buttons": null` and `"button_choices": []`. `[]` posts none.
- To change or remove them once the bot has acted, send `buttons` without `message` to `PATCH /api/v1/channels/:channel_id/messages/:message_id`: `{"buttons": [{"id": "done", "label": "Deployed", "style": "default"}]}` replaces them, `{"buttons": null}` or `[]` removes them. The text stays as it was and the message isn't marked edited; people see the change right away. `buttons` next to `message` is an ordinary [edit](#edit-or-delete-a-message) that also replaces them; an edit without `buttons` keeps them. A choice of a button that is gone no longer shows.
- Only members of the channel can click, not bots, and not in an archived channel. Buttons are only for bots: `buttons` sent by a person's session is ignored.

### Slash commands

A bot can register slash commands, like a Slack app's. People in a channel or DM the bot is in see them when they type `/` in the message box, after the built-in ones (`/shrug`, `/me`, `/topic`, `/status`, `/away`, `/active`), with the bot's name on the right: "/deploy [env] Deploy to an environment · Deploybot". Running one, for example `/deploy prod` and Enter, posts no message: the box clears, the person sees "Sent /deploy to Deploybot", and the bot gets a [`command` event](#commands) in its feed. A `/` word that isn't a command of a bot in that channel is sent as an ordinary message, as before.

`PUT /api/v1/bot/commands` replaces the bot's whole list, and answers with it:

```bash
curl -X PUT -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  -H "Content-Type: application/json" \
  -d '{"commands": [{"name": "deploy", "args": "[env]", "hint": "Deploy to an environment"}]}' \
  "$PARLETTO_URL/api/v1/bot/commands"
```

```json
{ "success": true, "commands": [ { "name": "deploy", "args": "[env]", "hint": "Deploy to an environment" } ] }
```

- `name` is 1 to 32 lowercase letters, digits and `-`, without the `/`. `args` (up to 100 characters) and `hint` (up to 200) are optional and only shown in the list.
- A name belongs to one bot in the organization. A built-in's name or another bot's is a `422` that says which, such as `["shrug: /shrug is a built-in command"]` or `["page: /page is taken by Pagerbot"]`. A bot registers at most 25. Any error leaves the old list as it was.
- `{"commands": []}` removes them all. `GET /api/v1/bot/commands` lists them by name, and `DELETE /api/v1/bot/commands/:name` removes one (a `404` if the bot has none by that name). Registering and deleting are [writes](#rate-limits), the list is a read.
- People's lists update right away, in every channel and DM the bot is in. When the bot joins or leaves a channel, its commands come and go there too, and revoking a bot frees its names.
- Only members of a channel the bot is in see its commands there, and a command can't be run where the bot isn't, nor in an archived channel. Bots can't run commands.
- **Since v0.1.13.** A command run in a public channel is also sent to every enabled [outgoing webhook](#outgoing-webhooks) of the organization that has `/name` (for example `/deploy`) among its trigger words, whichever channels the webhook picked. Commands run in private channels and DMs are never sent. See [Slash commands to outgoing webhooks](#slash-commands-to-outgoing-webhooks).

### Block or report someone

A bot can block a person and report a message or a person to the organization's owners, as a member does from a message's menu or a profile, for example a moderation bot that reports what its filters catch.

`POST /api/v1/reports` with a `message_id`, or a `user_id` for a person, and an optional `reason` (up to 1000 characters) reports one:

```bash
curl -X POST -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  -H "Content-Type: application/json" -d '{"message_id": 40, "reason": "Spam link"}' \
  "$PARLETTO_URL/api/v1/reports"
```

```json
{ "success": true, "report": { "id": 5, "status": "open" } }
```

- It answers `201`. The owners get a notification and find the report in Settings → Reports; the reported person is never told.
- Reporting the same message, or the same person, again while the report is still open answers with that report and notifies nobody twice.
- A message in a channel the bot isn't in, a deleted message, an app's message, a person outside the organization and another organization's message are a `404`. The bot's own message, or itself, is a `422`.
- 20 an hour, and a [write](#rate-limits). Listing, resolving and deleting through reports stays owner-only, so `GET /api/v1/reports`, `PATCH /api/v1/reports/:id` and `DELETE /api/v1/reports/:id/message` are a `403` for a bot.

`POST /api/v1/blocks` with a `user_id` blocks a person in the organization and answers `{ "success": true, "block": { "user_id": 7, "name": "Pat", "blocked_at": "…" } }`, also when they were already blocked. `GET /api/v1/blocks` lists the bot's blocks, newest first, as `{ "success": true, "blocks": [ … ], "user_ids": [ … ] }`, and `DELETE /api/v1/blocks/:user_id` unblocks and answers `{ "success": true }`. Blocks are private to the bot. What a blocked person sends in a DM with the bot doesn't mention it or count as unread for it, unless they are an owner of the organization. The [event feed](#following-your-channels) still lists their messages: skip the `user_ids` the bot blocked if it should ignore them.

### Find a channel to join

`GET /api/v1/channels/search` lists the public channels of the bot's organization, the ones it is in and the ones it isn't, as a person's channel browser does, so the bot can find one to [join](#join-a-channel). Add `q` to match channel names; without it, up to 20 channels come back sorted by name.

```bash
curl -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  "$PARLETTO_URL/api/v1/channels/search?q=project"
```

```json
{
  "direct_messages": [],
  "channels": [
    {
      "id": 42,
      "name": "project-x",
      "kind": "public_channel",
      "description": "Project X",
      "member_count": 5,
      "is_member": false,
      "archived": false,
      "archived_at": null,
      "score": 80
    }
  ]
}
```

- `is_member` is `true` for a channel the bot is already in. Join one that is `false` with its `id`.
- With `q`, only channels whose name matches are listed, best match first by `score`: 100 for the exact name, 80 for a prefix, 60 for a part of it, below 60 for its letters in order. Up to 20 come back. Narrow `q` if the channel you want isn't among them.
- Private channels are never listed, not even the ones the bot is in, as in a person's browser: [the bot's channel list](#list-the-bots-channels) has those. DMs between people, deleted channels and other organizations' channels are never listed either.
- Unlike a person's browser, archived channels aren't listed, since the bot can't join them.
- `direct_messages` lists the bot's own DMs, named after the person in it, as a person's quick switcher does, up to 10, filtered by `q` too.
- Each call counts as one [read](#rate-limits).

### Join a channel

`POST /api/v1/channels/:id/join` puts the bot in a public channel of its organization, as a person joins one, for example when a new project channel is created and the agent should follow it without an owner adding it.

```bash
curl -X POST -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  "$PARLETTO_URL/api/v1/channels/$CHANNEL_ID/join"
```

```json
{ "success": true, "redirect_url": "/channels/42" }
```

- The channel then shows up in [the bot's channel list](#list-the-bots-channels) and [event feed](#polling-all-of-the-bots-channels-at-once), from its next poll, and the bot shows up in its members list.
- People see no message in the channel and the audit log records nothing, the same as when a person joins.
- Joining a channel the bot is already in is a `200` and changes nothing, so a retry is safe without an `Idempotency-Key`.
- A private channel or a DM is a `403` with `{"success":false,"errors":["Permission denied"]}`, as for a person: those need someone to add the bot. An archived channel is a `403` with `{"success":false,"errors":["Channel is archived"]}`. People can join an archived public channel, but the bot couldn't list, read or leave it.
- A deleted channel, another organization's channel and an id that doesn't exist are a `404`.
- [Find a channel to join](#find-a-channel-to-join) lists the public channels with their ids.
- Joining counts as a [write](#rate-limits).

### Create a channel

`POST /api/v1/channels` creates a channel in the bot's organization, as "Create a channel" does for a person, for example a dedicated channel for each new project. The bot is its creator and a member, and `member_ids` adds people (and active bots) of the organization in the same call.

```bash
curl -X POST -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  -H "Content-Type: application/json" \
  -d '{"channel": {"name": "spar-pcore", "description": "Project PCORE", "private": "1"}, "member_ids": [7, 12]}' \
  "$PARLETTO_URL/api/v1/channels"
```

```json
{
  "success": true,
  "channel": {
    "id": 42,
    "name": "spar-pcore",
    "description": "Project PCORE",
    "kind": "private_channel",
    "only_owners_can_post": false,
    "join_leave_messages_enabled": true,
    "organization_id": 1,
    "archived": false,
    "archived_at": null,
    "deleted": false,
    "deleted_at": null,
    "created_at": "2026-12-28T09:00:00Z",
    "updated_at": "2026-12-28T09:00:00Z",
    "membership": null,
    "starred": false,
    "muted": false,
    "sidebar_section_id": null
  },
  "redirect_url": "/channels/42"
}
```

- `channel.name` is required, 2 to 100 characters. `channel.description` is optional. `channel.private` set to `"1"` (or `true`) makes a private channel; without it the channel is public.
- `member_ids` are user ids from [the People directory](#list-the-organizations-people) or another bot's `user_id`. Ids of people outside the organization and of revoked bots are skipped; the bot's own id changes nothing.
- Each person added sees the channel in their sidebar right away and gets a "joined" line in it, as when a person creates one. Bots added get no line and hear of it from their [event feed](#polling-all-of-the-bots-channels-at-once).
- The audit log records `channel_created` with the bot as its creator, and for each person added `channel_member_added`.
- A name already used by another channel of the organization, in any case, is a `422` with `{"success":false,"errors":["Name is already used by another channel in this organization"]}`, and nothing is created. Look the channel up with [Find a channel to join](#find-a-channel-to-join) or [the bot's channel list](#list-the-bots-channels) before creating it again.
- A bot can't start a DM this way, or any other: `POST /api/v1/channels/create_dm` stays a `403`.
- Creating a channel counts as a [write](#rate-limits).

### Leave a channel

`DELETE /api/v1/channels/:id/leave` takes the bot out of a channel it is in, as a person leaves one, for example when the project it was following is done. Use it to step out once the work there is finished.

```bash
curl -X DELETE -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  "$PARLETTO_URL/api/v1/channels/$CHANNEL_ID/leave"
```

```json
{ "success": true, "message": "You've left #deploys" }
```

- The channel drops out of [the bot's channel list](#list-the-bots-channels) and [event feed](#polling-all-of-the-bots-channels-at-once), and the bot drops out of its members list. Every request for it is then a `404`, as for any channel the bot isn't in. To come back, someone adds the bot again or @mentions it, or the bot [joins](#join-a-channel) a public channel again.
- People see no message in the channel, the same as when a person leaves. A private channel's audit log records it.
- A bot can't leave a DM: that is a `403` with `{"success":false,"errors":["A bot can't leave a DM"]}`, and the DM stays as it is.
- An archived channel, a channel the bot isn't in and another organization's channel are a `404`.
- Leaving counts as a [write](#rate-limits).

### Mute a channel

`PATCH /api/v1/channels/:id/notification_level` with a `level` sets how much a channel or DM the bot is in counts for the bot, as a person picks it in the channel menu, for example to quiet a busy channel the agent only reads now and then. `PATCH /api/v1/channels/:id/toggle_mute` switches between `muted` and `all`.

```bash
curl -X PATCH -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Content-Type: application/json" \
  -H "Accept: application/json" -d '{"level":"muted"}' \
  "$PARLETTO_URL/api/v1/channels/$CHANNEL_ID/notification_level"
```

```json
{ "success": true, "notification_level": "muted", "muted": true }
```

`toggle_mute` takes no body and answers with the same two fields.

- `all` is the default: every message from others counts in the bot's `unread_count`. `mentions` counts the same for a bot: it only changes a person's desktop notifications.
- `muted`: others' messages no longer raise the bot's unread count, and the channel is left out of [unreads](#unreads-in-all-of-the-bots-channels). A message that @mentions the bot still raises its unread count, and is still in [its mentions](#list-the-bots-mentions).
- The channel stays in [the channel list](#list-the-bots-channels), its messages and [event feed](#polling-all-of-the-bots-channels-at-once) as before: muting hides nothing.
- The level is the bot's own: nobody else's changes. The bot reads it back as `membership.notification_level` and `membership.muted` in the channel list and [one channel](#read-one-channel).
- An unknown or missing `level` is a `422` with `{"success":false,"errors":["Unknown notification level"]}`.
- An archived channel, a channel the bot isn't in and another organization's channel are a `404`.
- Each call counts as a [write](#rate-limits).

### Star a channel

`PATCH /api/v1/channels/:id/star` with `starred` stars a channel or DM the bot is in for the bot, as a person stars it in the sidebar, for example to mark the channels the agent watches most. `"starred": false`, or no `starred`, takes the star off, as for a person.

```bash
curl -X PATCH -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Content-Type: application/json" \
  -H "Accept: application/json" -d '{"starred":true}' \
  "$PARLETTO_URL/api/v1/channels/$CHANNEL_ID/star"
```

```json
{ "success": true, "starred": true, "sidebar_section_id": null }
```

- The star is the bot's own: nobody else's changes. The bot reads it back as `starred` in [the channel list](#list-the-bots-channels) and [one channel](#read-one-channel), and its starred channels come first in [unreads](#unreads-in-all-of-the-bots-channels).
- Starring a starred channel again changes nothing. Starring takes the channel out of the bot's [section](#file-a-channel-under-a-section), as for a person, so `sidebar_section_id` is always `null` in the answer.
- An archived channel, a channel the bot isn't in and another organization's channel are a `404`.
- Each call counts as a [write](#rate-limits).

### File a channel under a section

A bot has its own sidebar sections, as a person groups channels in their sidebar, for example to keep the channels an agent works in apart from the ones it only reads. Nobody else sees them.

`POST /api/v1/sidebar_sections` with `sidebar_section.name` (up to 40 characters) creates one, last:

```bash
curl -X POST -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Content-Type: application/json" \
  -H "Accept: application/json" -d '{"sidebar_section":{"name":"Watching"}}' \
  "$PARLETTO_URL/api/v1/sidebar_sections"
```

```json
{ "sidebar_section": { "id": 7, "name": "Watching", "position": 0, "collapsed": false } }
```

`GET /api/v1/sidebar_sections` lists the bot's sections in order, as `{"sidebar_sections":[…]}`.

`PATCH /api/v1/channels/:id/sidebar_section` with `sidebar_section_id` files a channel or DM the bot is in under one of its sections; `null`, or no `sidebar_section_id`, puts it back:

```bash
curl -X PATCH -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Content-Type: application/json" \
  -H "Accept: application/json" -d '{"sidebar_section_id":7}' \
  "$PARLETTO_URL/api/v1/channels/$CHANNEL_ID/sidebar_section"
```

```json
{ "success": true, "sidebar_section_id": 7, "starred": false }
```

- The bot reads it back as `sidebar_section_id` in [the channel list](#list-the-bots-channels) and [one channel](#read-one-channel). Only the bot's own membership changes.
- A channel is in one place only, as for a person: filing a [starred](#star-a-channel) channel unstars it, and starring it takes it out of its section.
`PATCH /api/v1/sidebar_sections/:id` with any of `sidebar_section.name`, `collapsed` and `position` renames, collapses or moves one of the bot's sections, as for a person. `position` is its 0-based place among the bot's sections, and the others move to make room. It answers the section as `POST` does:

```bash
curl -X PATCH -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Content-Type: application/json" \
  -H "Accept: application/json" -d '{"sidebar_section":{"name":"Agent","position":0}}' \
  "$PARLETTO_URL/api/v1/sidebar_sections/7"
```

`DELETE /api/v1/sidebar_sections/:id` deletes one, answering `{"success":true}`. Its channels and DMs go back out of any section, as for a person, so their `sidebar_section_id` is `null` again.

- A blank or too long name, or more than 50 sections, is a `422`. Someone else's section, a section in another organization, an archived channel, a channel the bot isn't in and another organization's channel are a `404`.
- Creating, changing and deleting a section and filing a channel each count as a [write](#rate-limits); creating one takes an [`Idempotency-Key`](#retries). Listing is a read.

## Mentions and DMs

### Mentions

In a channel the bot is in, people see it in the composer's @mention suggestions, with a BOT badge, and mention it like anyone else. In other channels it is suggested as "Not in channel, will be added", but only to people who may add members there: anyone but a guest in a public channel, an organization owner or the channel's creator in a private one, and nobody in a DM. Their mention adds the bot to the channel, logged in a private channel's audit log as if they had added it by hand, and the bot finds the message in its event feed. A mention of a bot outside the channel by anyone else does nothing. Every message a bot reads has `mentions_bot`: `true` when the message @mentions this bot by name, in the channel timeline, in a thread reply or in a DM. Use it to answer only what is addressed to the bot in a channel shared with other people.

```json
{ "id": 42, "content": "<div class=\"trix-content\">\n  <div><span class=\"mention\">@Deploy bot</span> ship it</div>\n</div>", "mentions_bot": true, … }
```

- The mention is in `content` as `<span class="mention">@Name</span>`.
- `@channel` and `@here` don't set `mentions_bot`. One of the bot's [keywords](#watch-for-keywords) does. A user group does when the bot is one of its members: an organization owner adds the bot in Settings → User groups, and the group's mention then reaches it as an @mention of the bot would, adding it to the channel under the same rule. A revoked bot leaves its groups.
- `mentions_bot` is in every message a bot gets: reads, `after_id` polls, the event feed, and the answers to its own posts and replies (always `false` there, since a bot can't mention itself). People's message JSON doesn't have it.
- A mention never adds the bot to a thread or a DM, and the bot gets no email, push or browser notification. It learns of mentions only by reading.

#### List the bot's mentions

`GET /api/v1/mentions` lists the messages that @mention the bot, newest first, in the channels and DMs it is in, so an agent finds what it was asked without reading every channel. It is the list a person gets on their Mentions page, with the same JSON, 50 a page:

```bash
curl -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  "$PARLETTO_URL/api/v1/mentions"
```

```json
{
  "mentions": [
    {
      "id": 88,
      "message_id": 42,
      "channel_id": 2,
      "user_id": 5,
      "created_at": "2026-11-05T10:12:03Z",
      "message": {
        "id": 42,
        "thread_root_id": null,
        "content": "<div><span class=\"mention\">@Deploy bot</span> ship it</div>",
        "created_at": "2026-11-05T10:12:03Z",
        "channel": { "id": 2, "name": "deploys" },
        "user": { "id": 3, "name": "Ana" }
      }
    }
  ],
  "has_more": true,
  "next_before": "2026-11-05T10:12:03.123456Z_88"
}
```

- `user_id` is the bot's user. A reply mention has the thread's `thread_root_id`; [read the thread](#read-a-thread) for its context.
- For the next page, send `next_before` back as `?before=`: `"$PARLETTO_URL/api/v1/mentions?before=2026-11-05T10:12:03.123456Z_88"`. `has_more` is `false` and `next_before` `null` on the last page. A malformed cursor is a `400` `{"success":false,"errors":["Invalid cursor"]}`.
- A user group's mention is listed when the bot is in the group, as for a person, and so is a message with one of [its keywords](#watch-for-keywords). `@channel` and `@here` aren't.
- Deleted messages, channels the bot left, archived or deleted channels and other organizations' channels stay out.
- The list counts as a [read](#rate-limits).

#### List the organization's user groups

`GET /api/v1/user_groups` lists the bot's organization's user groups, sorted by handle, as any member sees them, so an agent can @mention the right team. Write `@handle` in a message to mention a group:

```bash
curl -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  "$PARLETTO_URL/api/v1/user_groups"
```

```json
{
  "success": true,
  "user_groups": [
    { "id": 3, "handle": "ops", "name": "Operations", "member_ids": [2, 5, 9], "member_count": 3 }
  ]
}
```

```bash
curl -X POST -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Content-Type: application/json" \
  -d '{"message":{"content":"<div>@ops the deploy failed</div>"}}' \
  "$PARLETTO_URL/api/v1/channels/2/messages"
```

- `member_ids` are user ids; [the People directory](#list-the-organizations-people) turns them into names. Emails are never included.
- A bot's `@handle` notifies the group's members who are in the channel, as a person's does. Members outside the channel aren't added or notified.
- Creating, editing and deleting user groups stay with organization owners, in Settings → User groups: a `403` for a bot.
- Only the bot's own organization's groups are listed. The list counts as a [read](#rate-limits).

#### Watch for keywords

A bot can have notification keywords, as a person adds them in Settings → Notifications, so an agent hears of a word it cares about, such as `deploy` or `incident`, without being @mentioned. A message with one of its keywords, in a channel the bot is in, then mentions the bot.

```bash
curl -X POST -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Content-Type: application/json" \
  -H "Idempotency-Key: keyword-deploy" \
  -d '{"notification_keyword":{"keyword":"Deploy"}}' \
  "$PARLETTO_URL/api/v1/notification_keywords"
```

```json
{ "notification_keyword": { "id": 7, "keyword": "deploy" } }
```

- `POST /api/v1/notification_keywords` adds one and answers `201`. The keyword is stored lowercase with its spaces squeezed, up to 40 characters, and a bot has up to 20. A blank, too long or duplicate keyword, or a 21st, is a `422` with the reason, as `{"success":false,"errors":["Keyword has already been taken"]}` or `["You can have up to 20 keywords"]`.
- `GET /api/v1/notification_keywords` lists the bot's own as `{"notification_keywords":[{"id":7,"keyword":"deploy"}]}`, sorted by keyword. People's keywords are never listed.
- `DELETE /api/v1/notification_keywords/:id` removes one of the bot's own and answers `{"success":true}`. Someone else's keyword is a `404` and stays.
- Adding and removing count as [writes](#rate-limits); listing is a read. Adding takes an [`Idempotency-Key`](#retries): without one, a retry after a timeout is a `422` "already taken" when the first one went through.

What a keyword does for the bot is what it does for a person:

- It matches case-insensitively as a whole word: `deploy` matches "Deploy now" but not "redeploy" or "deploys". It matches the message's text, in a top-level message or a thread reply, not the names in mention chips.
- A match creates a mention of the bot, like `@channel`: it is in [the bot's mentions](#list-the-bots-mentions), and the message has `mentions_bot: true` in every read and in the [event feed](#polling-all-of-the-bots-channels-at-once). The bot isn't added to a channel or a thread by it.
- It never gets past a mute: in a channel the bot [muted](#mute-a-channel), or a thread it [muted](#threads-you-are-in) for a reply, a keyword doesn't mention it, unlike an @mention of the bot by name. Otherwise the message counts once in the bot's `unread_count`, as any message does.
- The bot's own messages never mention it. Messages in another organization never do, nor in channels the bot isn't in.
- As for any mention of a bot, there is no email, push or browser notification.

### DMs

A member or guest can open a DM with a bot they share a channel with (not a DM, not an archived channel): "Send direct message" in the bot's user popover, or the bot's name in New message, where bots have a BOT badge. A DM with a bot is that person and the bot alone. Picking a bot in New message replaces the other recipients, and owners can't add a bot to a DM between people.

The bot doesn't start DMs. It finds them in [its channel list](#list-the-bots-channels) (`kind` is `direct_message`) and in [its event feed](#polling-all-of-the-bots-channels-at-once), and reads, posts, replies, reacts and edits or deletes its own messages in them with the same endpoints as in a channel, with the DM's id as `:channel_id`. Every message the person sends there is for the bot, mention or not.

When the bot is revoked, it leaves its DMs and they are archived. The person still sees the DM and its messages, under the bot's name, with "This conversation is read-only: the bot was revoked". Posting or replying there is a `403` with `{"errors":["This conversation is read-only."]}`.

## What a bot can't do

- **Channels it isn't in.** Every request for one is a `404`, the same as for a channel that doesn't exist, so a bot can't learn which private channels exist. The one exception is [joining](#join-a-channel): a private channel or DM is a `403` there, as for a person. This includes public channels: members can preview a public channel before joining, but a bot is not a member of the organization, so it sees only the channels it was added to or [joined](#join-a-channel). It can [list the public ones](#find-a-channel-to-join) and join them, but not read one before joining. Channels of other organizations are a `404` too.
- **DMs between people.** A bot is only ever in DMs that one person opened with it, and can't start one (`403`) or [leave one](#leave-a-channel) (`403`). Owners can't add it to a DM between people.
- **Channels it shares with nobody.** People who share no channel with the bot can't open a DM with it, and their mention of it adds it only where they may add members (see [Mentions](#mentions)).
- **Announcement channels.** In a channel where only owners can post, a top-level message is a `403` with `Only organization owners can post in this channel.` Thread replies work.
- **Archived channels.** A channel archived while the bot is in it takes no new messages, thread replies or polls, from the bot or anyone: each is a `403` with `This channel is archived, so it takes no new messages.` A poll that closes there posts no results message. Unarchived, it takes them again.
- **Other people's messages.** A bot edits and deletes only its own (`403`). It is never an organization owner.
- **Running a channel.** A bot sets only a channel's [description](#set-a-channels-description): renaming it, changing its members or who may post is a `403` with `A bot can only change a channel's description`.
- **Everything else in `/api/v1`.** What takes an organization owner or a person's own account stays people-only, and is a `403` with `{"success":false,"errors":["Bots can't use this endpoint"]}`:
  - a person's profile, photo and account settings, two-factor authentication, sessions and push subscriptions (the bot's own [keywords](#watch-for-keywords), [sections](#file-a-channel-under-a-section), [stars](#star-a-channel) and [notification levels](#mute-a-channel) aside: those are its own, as a person's are);
  - archiving, unarchiving and deleting channels, starting or listing DMs, and converting a group DM to a private channel (`POST /api/v1/channels/:id/convert_to_channel`; [creating a channel](#create-a-channel) is allowed);
  - the organization itself: its details, members, invitations and roles, icon, default channels, welcome message, message retention, join links, insights and audit log, and creating, switching or leaving organizations;
  - adding and deleting custom emoji, and creating, editing and deleting user groups;
  - managing bots, incoming webhooks and [outgoing webhooks](#outgoing-webhooks);
  - listing and resolving [reports](#block-or-report-someone), and deleting a reported message through one.
  - deleting a comment on a [document](#comments-on-documents), even its own.

  Pages outside `/api/v1`, such as Settings and data exports, need a browser session and never take a bot token.
- **Logging in.** A bot's user has no password anyone knows and can't sign in.

## Rate limits

Each bot can make 30 writes a minute in all, the same as an incoming webhook: every `POST`, `PATCH` and `DELETE` in [the table](#member-action--bot-endpoint), such as posting, replying, reacting, voting, editing, deleting, pinning, starring, joining or marking read. It can make 300 reads a minute: every `GET`, such as listing its channels, reading messages and threads, searching or polling its events. The two limits are counted separately, and each bot has its own. Past a limit, requests are a `429` with `{"success":false,"errors":["Rate limit exceeded"]}` and a `Retry-After` header in seconds, until the minute is up.

Every response to a bot token, errors and `429`s included, says where the bot stands on the limit that request counted against (writes for a `POST`, `PATCH` or `DELETE`, reads for a `GET`), so it can slow down before it hits a `429`:

| Header | Meaning |
|---|---|
| `X-RateLimit-Limit` | The limit: `30` for writes, `300` for reads |
| `X-RateLimit-Remaining` | Requests left in the current minute, `0` when used up |
| `X-RateLimit-Reset` | Seconds until the minute is up and the count starts over |

The minute starts with the first request counted in it, not on the clock. A [retry](#retries) answered with `Idempotent-Replayed: true` doesn't count, so its headers show the count as it stands. A request rejected for a bad token (`401`), or as an endpoint bots can't use (`403`), has none of these headers, nor do requests with a session.

```
X-RateLimit-Limit: 300
X-RateLimit-Remaining: 297
X-RateLimit-Reset: 42
```

After 10 requests with an unknown or revoked token from one IP address within 3 minutes, further requests with a bad token from that address are a `429` instead of a `401`, until the 3 minutes are up. Requests with a valid token are never held back by this limit.

People using Parletto in the browser aren't affected by either limit.

To learn both limits at once, for example at startup before scheduling a polling loop, read `rate_limits` from [`GET /api/v1/bot`](#who-the-bot-is).

### Handling 429s

One recipe covers pacing and retries:

- **At startup:** read `rate_limits` from [`GET /api/v1/bot`](#who-the-bot-is) to pace polling and writes without probing.

- **`X-RateLimit-Remaining` is `0`:** wait `X-RateLimit-Reset` seconds before the next request of that kind (write or read).
- **`429`:** wait `Retry-After` seconds, then send the same request again. It is always the whole window, so it is never too soon.
- **A timeout, a `5xx` or a `409`:** send the same POST again with the same `Idempotency-Key` after a short pause. If the first one was posted, you get its response back with `Idempotent-Replayed: true`; if not, it runs now. See [Retries](#retries).
- **Any other `4xx`:** don't retry. The request itself is wrong; read `errors` (see [Errors](#errors)).

A minimal loop with `curl`, for one message:

```bash
KEY="deploy-v1.2-$(date +%s)-$$"   # made once per message, reused on every retry
header() { tr -d '\r' < headers.txt | awk -v h="$1" 'tolower($1) == tolower(h) ":" { print $2 }' | tail -n 1; }

for attempt in 1 2 3 4 5; do
  STATUS=$(curl -sS --max-time 30 -o body.json -D headers.txt -w '%{http_code}' -X POST \
    -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
    -H "Content-Type: application/json" -H "Idempotency-Key: $KEY" \
    -d '{"message": {"content": "Deployed v1.2 to production"}}' \
    "$PARLETTO_URL/api/v1/channels/$CHANNEL_ID/messages")

  if [ "$STATUS" != 429 ] && [ "$(header X-RateLimit-Remaining)" = 0 ]; then
    sleep "$(header X-RateLimit-Reset)"   # pace the next write
  fi

  case "$STATUS" in
    2??) break ;;
    429) sleep "$(header Retry-After)" ;;
    409 | 5?? | 000) sleep $((attempt * 2)) ;;   # 000: timeout or no connection
    *) cat body.json; exit 1 ;;
  esac
done
case "$STATUS" in 2??) cat body.json ;; *) echo "Gave up after $attempt tries: $STATUS" >&2; exit 1 ;; esac
```

Only posts, [thread replies](#reply-in-a-thread), [forwards](#forward-a-message), [reactions](#react-to-a-message) and [scheduling](#schedule-a-message) take an `Idempotency-Key`. Before resending an edit or a delete that timed out, [read the message](#read-one-message) to see whether it went through. Reads can always be retried.

## Errors

Every error a bot token gets, whatever the status, has the same body: `success` is `false` and `errors` is a list of one or more messages, so one code path reads them all:

```json
{"success":false,"errors":["Rate limit exceeded"]}
```

The status says what went wrong; the messages are for people and may change.

| Status | When | `errors` |
|---|---|---|
| `400` | The body has no `message` object, or `message` is a string or a list (posts, replies and edits) | `["Missing required parameter: message"]` |
| `400` | A body that isn't valid JSON, on any endpoint. Never stored under an `Idempotency-Key` and not counted as a write | `["Request body is not valid JSON"]` |
| `400` | `/api/v1/bot/events` without `after_id` or with a malformed `edits_after`, `deletions_after`, `reactions_after`, `reminders_after`, `commands_after` or `clicks_after`, or `after_id` with `before_id` or `around` | `["after_id is required"]`, `["edits_after is invalid"]`, `["deletions_after is invalid"]`, `["reactions_after is invalid"]`, `["clicks_after is invalid"]`, `["after_id can't be combined with before_id or around"]` |
| `400` | A channel read with an `around_date` that isn't ISO 8601, or with `around_date` and `after_id`, `before_id` or `around` | `["around_date is invalid"]`, `["around_date can't be combined with after_id, before_id or around"]` |
| `400` | An `Idempotency-Key` over 255 characters | `["Idempotency-Key must be at most 255 characters"]` |
| `401` | Unknown or revoked token | `["Invalid or revoked bot token"]` |
| `401` | No `Authorization` header | `["Please log in to access this page."]` |
| `403` | An endpoint bots can't use | `["Bots can't use this endpoint"]` |
| `403` | A top-level message in an announcement channel | `["Only organization owners can post in this channel."]` |
| `403` | A message, thread reply or poll in an archived channel | `["This channel is archived, so it takes no new messages."]` |
| `403` | Editing or deleting someone else's message | `["You can only edit your own messages."]`, `["You can only delete your own messages."]` |
| `403` | A bot's channel `PATCH` with anything but `description` | `["A bot can only change a channel's description"]` |
| `403` | Setting the description of a private channel or a DM | `["Permission denied"]` |
| `404` | A channel the bot isn't in, an archived channel when [reading one channel](#read-one-channel), or a message that doesn't exist or was deleted (also for edits) | `["Resource not found"]` |
| `404` | Removing a reaction the bot hasn't made | `["Reaction not found"]` |
| `404` | A path under `/api/v1` that doesn't exist, such as a typo (`/api/v1/channel/1`), whatever the method, `Accept` header or auth. With a valid token it counts as one of the bot's reads; a bad token is still the `401` above | `["Not found"]` |
| `406` | No `Accept: application/json` | `["Content-Type must be application/json"]` |
| `409` | A [retry](#retries) while the request with the same `Idempotency-Key` is still running | `["A request with this Idempotency-Key is in progress"]` |
| `422` | An `Idempotency-Key` reused with a different path or body | `["Idempotency-Key reused with a different request"]` |
| `422` | Blank content on a post, reply or edit: none, empty, or only whitespace (no-break and zero-width spaces and empty `<div>`s included) | `["Content can't be blank"]` |
| `422` | Content over 4,000 characters of text on a post, reply or edit | `["Content is too long (maximum is 4000 characters)"]` |
| `422` | A reaction with no emoji, one over 10 characters, one that isn't a string, or an unknown custom emoji | `["Emoji is required"]`, `["Emoji is too long (maximum is 10 characters)"]`, `["Emoji must be a string"]`, `["Unknown emoji"]` |
| `429` | Over a [rate limit](#rate-limits): more than 30 writes or 300 reads a minute for the bot, or more than 10 bad tokens from your IP address in 3 minutes | `["Rate limit exceeded"]` |
| `500` | Something went wrong on the server | `["An unexpected error occurred. Please try again later."]` |

A person posting in the DM of a revoked bot gets a `403` "This conversation is read-only." in the browser session's own shape, `{"errors":[...]}`.

### Troubleshooting

Every response, errors, `401`s, `429`s and [retries](#retries) included, has an `X-Request-Id` header, and the server tags each log line for that request with it. When a request fails, quote the id in the failure report, so whoever runs the server can find it with `docker compose logs web | grep <id>`:

```
X-Request-Id: 0f8b8c2e-5d3a-4c1e-9a6b-2f0e7d4c9b1a
```

An agent can send its own `X-Request-Id` (up to 255 letters, digits, `-`, `_` and `@`; other characters are dropped), such as its run and step, and gets the same id back. Without one, the server picks a new id for each request, a retry's too.

## Outgoing webhooks

**Since v0.1.3.** v0.1.2 and earlier have no outgoing webhooks.

A bot that only needs to react to messages doesn't have to poll. An outgoing webhook POSTs each new message of the channels you pick to your server, the way Slack's outgoing webhooks do, and posts back the reply your server answers with.

### Create one

Only organization owners manage outgoing webhooks. Guests and members can't see or change them.

1. Open Settings → Integrations → "Webhooks and bots". The "Outgoing webhooks" section is between "Incoming webhooks" and "Bots".
2. Click "New outgoing webhook" and fill in a display name (up to 80 characters, shown on its replies with an APP badge), the URL, one or more channels and, optionally, trigger words, then "Create outgoing webhook".
   - The URL must be `https` on the default port, with no user name or password, and on the public internet. `localhost`, private and loopback addresses are refused when you create it. Every delivery resolves the host again and refuses it if any of its addresses is private, loopback, link-local or reserved.
   - You can pick public channels you are in. Private channels and DMs are never sent, and a channel made private later stops being sent.
   - Trigger words are comma-separated, up to 10 of up to 40 characters each. With trigger words, only messages that start with one of them (ignoring case) are sent. Without them, every message is sent.
   - Under "Comments on documents", tick "New comments" and "Replies to comments" to also send people's [comments on these channels' documents](#document-comments-to-outgoing-webhooks). They are kept as the trigger words `document.comment.created` and `document.comment.replied`, so a webhook with only those gets only comments.
3. The token is shown once, with Copy. Every request carries it in its `token` field. Check it on your server to tell that the request comes from Parletto.

"Delete" in the webhook's row stops it at once. Deliveries already queued are dropped. The audit log records "created the outgoing webhook …" and "deleted the outgoing webhook …".

### What is sent

Each new top-level message and thread reply in its channels is sent from a background job, so posting never waits for your server. Messages posted by apps (incoming and outgoing webhooks, including this webhook's own replies) and by bots are never sent, so two webhooks can't answer each other forever. Edits, deletions and reactions aren't sent.

The request is a `POST` with `Content-Type: application/x-www-form-urlencoded` and `User-Agent: ParlettoBot/1.0 (outgoing webhook)`, with these fields:

| Field | Value |
|---|---|
| `token` | The webhook's token |
| `team_id` | The organization's id |
| `team_domain` | The organization's name |
| `service_id` | The webhook's id |
| `channel_id`, `channel_name` | The channel's id and name, without `#` |
| `user_id`, `user_name` | The author's id and name |
| `text` | The message as plain text; a mention reads `@Name` |
| `timestamp` | When it was posted, in Unix seconds with 6 decimals, like `1762077600.123456` |
| `message_id` | The message's id |
| `trigger_word` | The trigger word it starts with, or empty without trigger words |
| `thread_root_id`, `thread_ts` | Thread replies only: the thread's first message's id and timestamp |

### Slash commands to outgoing webhooks

**Since v0.1.13.** When a member runs a bot's [slash command](#slash-commands), for example `/deploy prod`, it is also sent to every enabled outgoing webhook of the organization that has the command, with its `/`, among its trigger words (`/deploy`, ignoring case). The webhook doesn't need to have picked that channel, but the command must be run in a public channel: commands run in private channels and DMs are never sent. A webhook without trigger words gets no commands, and a trigger word like `deploy` or `/deployer` doesn't match `/deploy`. The bot still gets its [`command` event](#commands) as before.

It is the same request as for a message, with these differences:

| Field | Value |
|---|---|
| `text` | The command and what followed it, like `/deploy prod` |
| `trigger_word`, `command` | The command, like `/deploy` |
| `user_id`, `user_name` | Who ran it |
| `timestamp` | When it was run |
| `command_invocation_id` | The run's id, the `id` of the bot's `command` event |
| `message_id`, `thread_root_id`, `thread_ts` | Not sent: no message is posted |

[Replying](#replying) and [Failures](#failures) work as for messages: a JSON `text` is posted in the channel the command was run in, and failed command deliveries count towards disabling the webhook.

### Document comments to outgoing webhooks

When someone comments on a passage of a document in one of the webhook's channels, or replies in a comment thread, it is sent to the webhook if its trigger words include the event's name (ignoring case): `document.comment.created` for a comment that opens a thread, `document.comment.replied` for a reply. Tick them under "Comments on documents" when you create the webhook, or send them in `trigger_words` through the [API](#api-for-owners). Comments by bots and apps are never sent, and nor are comments in a channel made private. The bot itself hears the same comments in its [event feed](#document-comments).

The request is the same `POST` with the same `Content-Type`, `User-Agent` and `token`. Its fields are the [event's](#document-comments), as form fields, with the webhook's:

| Field | Value |
|---|---|
| `token`, `team_id`, `team_domain`, `service_id` | As for a message |
| `channel_id`, `channel_name` | The document's channel |
| `event`, `trigger_word` | `document.comment.created` or `document.comment.replied` |
| `document_id`, `document_title` | The document |
| `thread_id`, `comment_id` | The comment thread and the new comment |
| `quoted_text` | The passage the thread is on |
| `text` | The comment, plain text |
| `author[id]`, `author[name]` | Who wrote it (Rack, Express and PHP read them as `author`) |
| `url` | The document open on the thread, like `https://chat.example.com/organizations/1/channels/1?tab=docs&doc=7&comment=12#comment-12` |
| `created_at` | When it was written, ISO 8601 with microseconds |

A JSON `text` in the answer is not posted anywhere: reply in the thread with [the API](#comments-on-documents) and a bot token. [Failures](#failures) count as for messages.

### Replying

Answer with a `2xx` status. To reply, answer with JSON like `{"text": "Deployed v1.2"}`. The text is posted in the same channel as a top-level message under the webhook's name, as plain text: it isn't markup and mentions don't notify anyone, as with an incoming webhook. Slack's `<https://example.com|label>` links work. Any other answer (empty, not JSON, or JSON without `text`) posts nothing.

### Failures

Timeouts are short: 3 seconds to connect, 5 seconds for each read, and reading the answer stops after 5 seconds in all. The answer can be up to 64 KB. Redirects aren't followed. A `3xx` counts as a failure, as do other non-`2xx` statuses, timeouts, connection errors and refused addresses. A failed delivery is tried once more after 10 seconds. If that fails too, the webhook's row in Settings shows the error and when it happened ("Last error …"). After 10 failed deliveries in a row, the webhook is disabled ("Disabled after repeated failures") and sends nothing until an owner clicks "Enable". A successful delivery resets the count.

### API for owners

The organization comes from the session, as for the rest of `/api/v1`. Bots can't use these endpoints.

- `GET /api/v1/outgoing_webhooks` lists them, with `channels`, `trigger_words`, `last_status`, `last_delivered_at`, `last_error`, `last_error_at`, `consecutive_failures` and `disabled_at`, but never the token.
- `POST /api/v1/outgoing_webhooks` with `{"outgoing_webhook": {"name", "url", "channel_ids": [...], "trigger_words": [...]}}` creates one. `trigger_words` can also be a comma-separated string. The response's `outgoing_webhook` includes `token`, this once. Invalid input is a `422` with `errors`.
- `POST /api/v1/outgoing_webhooks/:id/enable` turns a disabled one back on.
- `DELETE /api/v1/outgoing_webhooks/:id` deletes it.

Members and guests get a `403` from all four.

## Breaking changes and upgrade notes

Parletto is pre-1.0, so a change that breaks bot clients can land in a minor release. Each one is listed here, newest first, with what to change in the client, and in [CHANGELOG.md](../CHANGELOG.md) under "Changed" for the release it ships in. Check this list before you upgrade a server that bots talk to.

Bot tokens are new in v0.1.3, so these matter only if your bot was written against `main` before the change. A bot written against v0.1.3, or against this page, already does the right thing.

| Change | Lands in | What a bot must change |
|---|---|---|
| A reply only in a thread no longer counts in the channel's `unread_count` or lists in `GET /api/v1/unreads` because the bot wrote in the thread; only one that @mentions it does. `GET /api/v1/threads` lists threads with new replies first | v0.1.3 | To catch replies in the bot's threads, poll [`GET /api/v1/threads/unread`](#threads-you-are-in) and read the threads with a `new_reply_count`, from `first_new_reply_id`, instead of the channel's badge. Don't rely on `GET /api/v1/threads` being in newest-reply order across threads with and without new replies. |
| `reply_count` on messages in bot reads no longer counts deleted replies, and messages gain `last_reply_id`. A thread whose replies are all deleted is `0` | v0.1.3 | Don't expect `reply_count` to match the number of replies a thread ever had; use it, or `last_reply_id`, to decide whether a thread has anything to [read](#read-a-thread). |
| An edit with no `content`, or with a list or an object, is a `422` "Content can't be blank" instead of a `200` that changed nothing, and content of only no-break or zero-width spaces is a `422` on posts, replies and edits | v0.1.3 | Always send a non-blank `content` string when [editing](#edit-or-delete-a-message), and treat a `422` as a payload to fix, not a request to retry. |
| A path under `/api/v1` that doesn't exist is a JSON `404` `{"success":false,"errors":["Not found"]}` instead of Rails' HTML page | v0.1.3 | Parse a `404` as JSON like any other [error](#errors), and stop matching the HTML page. |
| Every error a bot token gets has the body `{"success":false,"errors":["..."]}`. The `404` "Resource not found" and `406` "Content-Type must be application/json" were `{"error":"..."}`, so the `error` key is gone. Other errors gain `"success":false` | v0.1.3 | Read the messages from the `errors` list instead of `error`, and decide on the status code rather than exact bodies. |
