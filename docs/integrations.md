# Integrations

**Since v0.1.3.** Everything described here is new in v0.1.3 or later; see [CHANGELOG.md](../CHANGELOG.md) for what each release has.

## Incoming webhooks

Scripts, CI and monitoring can post into a channel. An organization owner opens Settings → Integrations → "Incoming webhooks", clicks "New webhook", names it and picks one of their channels. The URL is shown once: copy it then, because only a digest of its token is stored. Post JSON with a `text` field (Slack's field name):

```bash
curl -X POST -H "Content-Type: application/json" \
  -d '{"text": "Deployed v1.2 to production"}' \
  https://parletto.example.com/hooks/YOUR_TOKEN
```

The message shows the webhook's name with an APP badge. The text is plain (HTML shows as typed), up to 4,000 characters, and mentions such as `@channel` notify nobody. A success is `201` with `{"ok": true, "message_id": ...}`. A revoked or unknown URL, or an archived or deleted channel, is `404`; blank or too long text is `422`; a body over 16 KB is `413`; more than 30 posts a minute to one webhook is `429`. "Revoke" stops a URL at once. Keep the URL secret: anyone with it can post to the channel. The audit log records who created or deleted each webhook, with its name and channel but never its URL.

Slack-format payloads work too, so tools that post to a Slack incoming webhook (GitHub Actions notifiers, Grafana, Sentry, Uptime Kuma, scripts) can point at the Parletto URL unchanged: a JSON body or a form with a `payload=<json>` field; `<https://…|label>` links become links (http and https only); without `text`, the text of section blocks and attachments (`pretext`, `text` or `fallback`) is posted; everything else (`username`, `icon_emoji`, `<!channel>`…) is ignored or shown as typed, and nobody is notified. A `payload=` form or an `Accept: text/plain` request gets Slack's plain `ok` with `200` instead of the JSON `201`.

## Outgoing webhooks

To have new messages pushed to your server instead of polling, an owner creates an outgoing webhook in Settings → Integrations → "Outgoing webhooks", with an https URL, one or more public channels and optional trigger words. Each new message there is POSTed as a Slack-format form with the webhook's token, and a `{"text": "..."}` answer is posted back as its reply. People's comments on the channels' documents can be sent too, by ticking "Comments on documents". See [Outgoing webhooks in docs/bots-api.md](bots-api.md#outgoing-webhooks).

## Bots and the API

For scripts and bots that also read messages, reply in threads, react or edit and delete their own messages, an owner creates a bot in Settings → Integrations → "Webhooks and bots", copies its token (shown once) and adds the bot to channels. Requests send `Authorization: Bearer <token>` and `Accept: application/json` to `/api/v1`, and the bot sees only the channels it was added to and the DMs people open with it. People in those channels can @mention it, and the API marks those messages with `mentions_bot`. See [docs/bots-api.md](bots-api.md) for every endpoint, with curl examples.
