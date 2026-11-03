# Bot API

**Not in v0.1.2.** Bot tokens are on `main` and ship in the next release.

A bot is a token that scripts, CI jobs and chat bots use to read and post through Parletto's JSON API, `/api/v1`. It posts as its own user, with its name, its avatar and a BOT badge. It works only in the channels an owner adds it to, and only for five actions: list its channels, read a channel's messages, post a message, reply in a thread and react.

If you only need to post one-way notifications into one channel, an [incoming webhook](../README.md#incoming-webhooks) is simpler: one URL, no headers, Slack-compatible payloads.

## Create a bot

Only organization owners manage bots.

1. Open Settings → Integrations → "Webhooks and bots". The "Bots" section is below "Incoming webhooks".
2. Click "New bot", give it a name (2 to 50 characters) and, if you like, an avatar image (up to 5 MB), then "Create bot".
3. The token is shown once, with Copy. Copy it then: only a digest of it is stored, so nobody can show it again. It starts with `pbot_`. The list shows only its first characters (such as `pbot_HHXtQG`) to tell tokens apart.

The bot's user is in no organization. It isn't listed in Members or People, can't be mentioned or sent a DM, and can't log in. The audit log records "created the bot …".

## Add the bot to channels

A new bot is in no channels and can do nothing. In its row in the Bots list, pick a channel from "Add to channel…". You can add it to any channel you are in, public or private, but not to DMs, and not to archived channels. Take it out of a channel with the × next to the channel's name.

## Revoke a bot

"Revoke" in the bot's row stops the token at once: the next request with it is a `401`. The bot leaves all its channels. Messages it posted stay, with its name. The audit log records "revoked the bot …". To replace a leaked token, revoke the bot and create a new one.

## Authenticate

Send the token in an `Authorization: Bearer` header, and ask for JSON with `Accept: application/json` on every request. Without the `Accept` header the API answers `406` with `{"error":"Content-Type must be application/json"}`, even if you sent `Content-Type: application/json`. Requests with a body also need `Content-Type: application/json`.

The examples below use these variables. `CHANNEL_ID` and `MESSAGE_ID` come from the responses.

```bash
export PARLETTO_URL=https://parletto.example.com
export PARLETTO_TOKEN=pbot_...
```

A request with a bot token never uses a browser session, and the bot always acts in the organization it was created in. Keep the token secret: anyone who has it can read and post in the bot's channels.

## Endpoints

Every response below is from a real request, shortened: `…` marks left-out fields, and whitespace in `content` is trimmed. Every success is a `200`.

### List the bot's channels

`GET /api/v1/channels` lists the channels the bot is in, sorted by name. DMs and archived channels are not included.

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
      "organization_id": 1,
      "archived": false,
      …
    }
  ]
}
```

`kind` is `public_channel` or `private_channel`. `only_owners_can_post` is `true` for an announcement channel, where a bot can only reply in threads.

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
      "content": "<div class=\"trix-content\">\n  <div>Hello everyone! Welcome to Parletto!</div>\n</div>",
      "user_id": 1,
      "channel_id": 1,
      "thread_root_id": null,
      "also_in_channel": false,
      "created_at": "2026-10-29T11:56:17Z",
      "edited": false,
      "reply_count": 0,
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

- `content` is HTML. (A development server also wraps it in `<!-- BEGIN … -->` comments naming the view files. Production doesn't.)
- `user.bot` is `true` for messages posted by a bot.
- For older messages, while `has_more` is `true`, pass `oldest_id` as `before_id`: `…/messages?before_id=1`.
- `?around=MESSAGE_ID` returns up to 10 messages on each side of that message, with `has_newer`, `target_id` and `target_thread_root_id`.

#### Polling for new messages

`?after_id=MESSAGE_ID` returns up to 20 messages that came after that one, oldest first, with `has_more` (more newer messages remain), `oldest_id` and `newest_id`. Keep `newest_id` from each answer and pass it as the next `after_id`. While `has_more` is `true`, ask again at once. When it's `false`, wait before the next poll. A page with no new messages has an empty `messages` and a `null` `newest_id`, so keep your old cursor. A deleted message's id works as a cursor too. To start, take the newest `id` from a plain read. `after_id` can't be combined with `before_id` or `around` (`400`).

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

Each poll counts against the bot's 300 reads a minute (see [Rate limits](#rate-limits)), so poll every few seconds, not in a tight loop.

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

`content` is read as HTML, like the message editor's output. Plain text works, but text that looks like a tag, such as `<branch>`, is read as one: escape `<` as `&lt;` to keep it. For formatting, send HTML such as `<div>Build <strong>passed</strong></div>`. Unsafe HTML is removed. The text can be up to 1,000 characters, not counting tags. Members in the channel are notified as for any message.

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

A bot can't read a thread's replies: `GET …/messages/:message_id/thread` is a `403`.

### React to a message

`POST /api/v1/channels/:channel_id/messages/:message_id/reactions` with an `emoji`. It toggles, as clicking a reaction does: the first call adds it (`"action": "added"`), the same call again removes it (`"action": "removed"`). Use an emoji character such as `🚀`, or `:name:` for one of the organization's custom emoji.

```bash
curl -X POST -H "Authorization: Bearer $PARLETTO_TOKEN" -H "Accept: application/json" \
  -H "Content-Type: application/json" \
  -d '{"emoji": "🚀"}' \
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

## What a bot can't do

- **Channels it isn't in.** Every request for one is a `404`, the same as for a channel that doesn't exist, so a bot can't learn which private channels exist. This includes public channels: members can preview a public channel before joining, but a bot is not a member of the organization, so it sees only the channels it was added to, as a guest does. Channels of other organizations are a `404` too.
- **DMs.** A bot can't be added to a DM or sent one.
- **Announcement channels.** In a channel where only owners can post, a top-level message is a `403` with `Only organization owners can post in this channel.` Thread replies work.
- **Everything else in `/api/v1`.** Editing or deleting messages, reading threads, search, members, people, joining channels, creating channels, managing bots and webhooks: each is a `403` with `{"success":false,"errors":["Bots can't use this endpoint"]}`.
- **Logging in.** A bot's user has no password anyone knows and can't sign in.

## Rate limits

Each bot can post, reply and react 30 times a minute in all, the same as an incoming webhook, and read (list its channels, read messages) 300 times a minute. The two limits are counted separately, and each bot has its own. Past a limit, requests are a `429` with `{"success":false,"errors":["Rate limit exceeded"]}` and a `Retry-After` header in seconds, until the minute is up.

After 10 requests with an unknown or revoked token from one IP address within 3 minutes, further requests with a bad token from that address are a `429` instead of a `401`, until the 3 minutes are up. Requests with a valid token are never held back by this limit.

People using Parletto in the browser aren't affected by either limit.

## Errors

| Status | When | Body |
|---|---|---|
| `400` | The body has no `message` (for posts and replies) | `{"success":false,"errors":["Missing required parameter: message"]}` |
| `401` | Unknown or revoked token | `{"success":false,"errors":["Invalid or revoked bot token"]}` |
| `401` | No `Authorization` header | `{"success":false,"errors":["Please log in to access this page."]}` |
| `403` | An endpoint bots can't use | `{"success":false,"errors":["Bots can't use this endpoint"]}` |
| `403` | A top-level message in an announcement channel | `{"errors":["Only organization owners can post in this channel."]}` |
| `404` | A channel the bot isn't in, or a message that doesn't exist or was deleted | `{"error":"Resource not found"}` |
| `406` | No `Accept: application/json` | `{"error":"Content-Type must be application/json"}` |
| `422` | Blank or too long content, a blank emoji or an unknown custom emoji | `{"errors":["Content can't be blank"]}`, `{"errors":["Content is too long (maximum is 1000 characters)"]}`, `{"errors":["Emoji is required"]}`, `{"errors":["Unknown emoji"]}` |
| `429` | Over a [rate limit](#rate-limits): more than 30 writes or 300 reads a minute for the bot, or more than 10 bad tokens from your IP address in 3 minutes | `{"success":false,"errors":["Rate limit exceeded"]}` |
