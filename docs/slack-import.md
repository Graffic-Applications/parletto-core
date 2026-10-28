# Import from Slack

**Not in v0.1.2.** `parletto:import:slack` is on `main` and ships in the next release.

Moves a Slack workspace's public channels into an existing Parletto organization: members, channels, messages, thread replies and reactions.

1. In Slack, a workspace admin exports the workspace (Workspace settings → Import/Export Data → Export) and downloads the zip.
2. Create the organization in Parletto first, and note its slug (in its URL and in Settings → Details).
3. Unzip the export where the server can read it. The folder holds `users.json`, `channels.json` and one folder per channel with `YYYY-MM-DD.json` files. With Docker, copy it into the container, for example `docker compose cp slack-export web:/tmp/slack-export`.
4. Run, from the directory that holds `docker-compose.yml`:

```bash
docker compose exec web bin/rails "parletto:import:slack[acme,/tmp/slack-export]"
```

The quotes matter in most shells because of the square brackets. Without Docker, run `bin/rails "parletto:import:slack[ORG_SLUG,/path/to/export]"` from the app directory.

What it does:

- **People.** A Slack user with an email address becomes a member of the organization. An existing Parletto account with that email is reused, otherwise an account is created with the Slack display name and a random password, and no email is sent. The command prints the accounts it created: invite them, or send each one a link from `bin/rails parletto:reset_password EMAIL=...`. Bots, and users without an email (usually deleted ones), post as a single "Slack import" user, which is not a member of the organization and cannot sign in.
- **Channels.** Only public channels. A channel whose name matches an existing one (ignoring case) is reused as it is; otherwise it is created as a public channel with the Slack purpose as its description (cut to 250 characters), and archived if it was archived in Slack. Slack channel members become channel members.
- **Messages.** Regular messages, bot messages and replies also sent to the channel, with their Slack time. Slack formatting becomes Parletto formatting: bold, italic, strikethrough, code, code blocks, links, and mentions of imported people. Replies stay in their thread. Reactions are imported for common emoji; custom and less common emoji are skipped. Files, pins, bookmarks, joins and leaves are skipped. Nobody is notified, and imported channels are marked read for everyone.
- **Summary.** At the end it prints users created and reused, channels created and reused, messages, replies, reactions, and what was skipped and why.

Running it again with the same export is safe: messages already imported are recognised by their Slack timestamp and nothing is created twice, so you can rerun it after fixing a problem. Each channel is imported on its own, so a broken file stops only that channel: the command names it, goes on with the others and exits with status 1. A missing or unreadable `users.json` or `channels.json`, an unknown organization slug or a wrong path stops the command before anything is imported, also with status 1.
