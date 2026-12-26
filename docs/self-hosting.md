# Self-hosting: more operator tasks

**Since v0.1.3.** Everything described here is new in v0.1.3 or later; see [CHANGELOG.md](../CHANGELOG.md) for what each release has.

The [README](../README.md#self-host-with-docker) covers installing, checking, upgrading and backing up a server, and [docs/operations.md](operations.md) running it day to day: memory, logs, disk, background jobs and restarts. This page covers the rest.

## Server health in the app

Organization settings → **Server health** runs the checks of [`parletto:doctor`](../README.md#check-your-install) and lists them: a green, amber or red dot, the check's name and its message, and for a warning or failure a "How to fix" link to the docs section. The header shows the version and commit and when the checks ran, and "Run checks again" runs them again. Nothing changes and no email is sent. The latest release is asked from GitHub at most once an hour (after a failure, every 5 minutes), and "Run checks again" asks again; `PARLETTO_UPDATE_CHECK=0` and `PARLETTO_DOCTOR_OFFLINE=1` apply here too. A server's configuration is not for every organization owner on a shared server, so the page is there only for the owner of the server's only organization, or for anyone whose email is in `PARLETTO_SERVER_ADMINS` (comma-separated, any case, for example `PARLETTO_SERVER_ADMINS=ada@example.com`). Everyone else has no sidebar entry, and the page and `GET /api/v1/server_health` are a 404 for them. On a Docker Compose install a Last backup line says when `bin/backup` last ran, and WARNs after 2 days or when it never has. Backups made some other way, or by a `bin/backup` from before this version, don't count.

## Update notice

When a newer Parletto release is out, the same server admins see a banner at the top of organization settings: "Parletto 0.1.20 is available", with links to [How to upgrade](https://parletto.com/docs/self-hosting/upgrading/) and the release notes on GitHub. Closing it hides it for that release, in that browser, and a later release shows it again. Members and other organization owners never see it, and the organization JSON carries `update_available` (`version`, `release_url`, `upgrade_url`) only for server admins. The browser never asks GitHub. The server makes the request in a background job, the same anonymous one as `parletto:doctor`, and keeps the answer for a day (a failure too), so it asks at most once a day and only after a server admin has opened Parletto. Upgrading is still done on the server, as in [UPGRADING.md](../UPGRADING.md).

For an air-gapped server, or to keep Parletto from contacting GitHub at all, set `PARLETTO_UPDATE_CHECK=0` (or `false`) in `.env`. That turns off the notice and the doctor's release check. A host that upgrades every release itself can turn off just the notice in an initializer:

```ruby
# config/initializers/update_notice.rb
Rails.application.config.x.update_notice = false
```

## Feedback from your members

Anyone signed in can use **Send feedback** in Settings, next to Logout: one box, kept with the page they were on, the version and commit, their browser, who they are and the organization they had open, at most 5 an hour each. The same server admins see it in a Feedback section below the checks on Server health, newest first. Nothing is emailed and nothing leaves the server. From a shell, `docker compose exec web bin/rails "parletto:feedback:list[7d]"` prints what came in over the last 7 days (the default), one block per item with its time, person, organization, page, version, browser and text; `[2026-11-01]` starts at a date instead. Quote the brackets, as some shells read them.

## Import a Parletto export

To move an organization between servers, for example from app.parletto.com to your own, download its export as an owner (Settings → Details → "Download export (JSON)"), create the organization on the new server, copy the file there (with Docker, `docker compose cp parletto-acme-2026-10-28.json web:/tmp/`) and run:

```bash
docker compose exec web bin/rails "parletto:import:parletto[acme,/tmp/parletto-acme-2026-10-28.json]"
```

Members are matched by email. Anyone without an account gets one with their exported name and a random password, no email is sent, and the command lists them so you can invite them or send a link from `parletto:reset_password`. Exported owners join as members unless you add `IMPORT_KEEP_OWNERS=1`; the command lists them either way. Someone who is already a member keeps their role. Channels are reused by name (ignoring case) or created as public or private with their description, private channels and DMs keep their members, and messages keep their text, author, time, thread, reactions and pin. Messages by people who are no longer members post as one "Parletto import" user that can't sign in. Uploads are not in the export, so attachments are counted and skipped. A channel's canvas comes across with its formatting and every saved version, by the same people, its versions numbered from 1 again; its files are counted and skipped like a message's, and a channel that already has a canvas keeps its own. Custom emoji come with their images; one whose name the organization already uses is left as it is, and one with a missing or invalid image is counted and skipped. Nobody is notified, imported channels are marked read, and running it again creates nothing new. An export from a newer Parletto version than the server is refused: upgrade first. The organization's audit log records "Parletto import imported data into the organization" with counts of what was created; a refused import records nothing.

## Notifications when Parletto is closed

Settings → Notifications has "Notify me on this device when Parletto is closed", which subscribes that browser to Web Push. Members who never open Settings are asked too: until they answer, the sidebar shows a "Turn on notifications" card that asks for the browser's permission and subscribes the device in the same click. It shows once per device, only where push can work (not when the permission was already allowed or blocked, and on iPhone and iPad only in Parletto added to the Home Screen, since Safari itself has no Web Push), and "Not now" hides it on that device. A subscribed device gets a notification for a DM, an @mention, @channel or @here, a user group mention or one of the member's notification keywords, and for every other new message in a channel the member has on "All messages", the default. It is sent unless the member has Parletto in the foreground somewhere: a visible tab or app shows the in-app notification instead, while a tab in the background, a minimized window or a phone app switched away from still gets the push. The in-app rules apply: never for their own message, nothing while notifications are paused or outside the member's notification schedule (Settings → Notifications → "Notification schedule": every day, weekdays or chosen days, between two times in their time zone, or with Custom each day's own hours), nothing from a muted channel except a direct @name, nothing from a DM set to "Only mentions" or muted, and guests only for channels they are in. Bots never get one. A reply in a thread also pushes to the people who follow the thread, as in Slack: everyone who wrote the thread's first message or a reply still in it, or is mentioned in one of them (an @name, @channel or @here, a user group or a keyword), except the reply's author and anyone who muted the thread. Members who only got the thread's unread badge, without ever writing in it or being mentioned in it, get none, and the channel's notification level doesn't stop it; thread notifications replace each other per thread and open the reply in its thread. The notification shows the DM's sender or the channel's name and up to 140 characters of the message as plain text, and clicking it opens the message. Its "Mark as read" button reads the channel up to that message (or the thread) without opening Parletto, and clears the notification on the member's other devices too. A new one from the same channel replaces the previous one. A mention outside a DM (an @name, @channel or @here, a user group or a keyword, in the channel or in a thread reply) is titled like the in-app one, for example "Ada Admin mentioned you in General", and keeps its own notification, which later messages in that channel or thread don't replace. Only devices still signed in get pushes: when a session is signed out, or expires after 30 days without use, its device is unsubscribed (by the daily cleanup, or at the next push), so a lost laptop stops getting message previews. A device the push service no longer knows (404 or 410) is unsubscribed too; other failures are logged and never hold up the message itself. Where Parletto is installed from the browser (Chrome or Edge, on Android or a computer), its icon shows the member's unread total, from the open app and from each push, and clears at zero and on sign-out.

Web Push needs HTTPS (http://localhost is fine for trying it) and a browser that supports push. Otherwise the setting says "Needs HTTPS and a browser that supports push". Pushes don't go straight to the device: the server sends them to the browser vendor's push service (Google for Chrome, Mozilla for Firefox, Apple for Safari), and that service delivers them, so your server must be able to reach it. The payload is encrypted for the browser, so the push service can't read it. The VAPID key that signs them comes from the `web_push` credentials (`vapid_public_key` and `vapid_private_key`) when set. Otherwise it is derived from `SECRET_KEY_BASE`, so no new variables are needed. Changing `SECRET_KEY_BASE` means everyone turns it on again. The service worker is served at `/service-worker.js` with `Cache-Control: no-cache`. If a CDN such as Cloudflare sits in front of Parletto, don't let it cache that file for long. If the setting says it is unavailable, the HTTPS and Push lines of [`parletto:doctor`](../README.md#check-your-install) say whether HTTPS is enforced and where the VAPID key comes from, and FAIL when a `web_push` credentials value is not a valid key. If pushes never arrive, the second Push line says whether the server can reach each push service; one behind a firewall or proxy needs outbound HTTPS to `fcm.googleapis.com`, `updates.push.services.mozilla.com` and `web.push.apple.com`.

To confirm the whole path works, including the browser's permission, the service worker, the push service and the encryption, which `parletto:doctor` can't check from the server, turn the setting on and click "Send a test notification" below it once doctor says HTTPS and Push are OK. That device alone gets a "Test notification from <organization>" right away, even with the tab closed. If the push service no longer knows the device, it is unsubscribed and the page says to turn the switch off and on again; any other refusal shows the push service's HTTP status. It is limited to 5 tests a minute per person.

## Away emails about unread DMs and mentions

When SMTP is set up ([Email (SMTP)](../DEPLOYMENT.md#email-smtp)), members who missed direct messages or mentions get an email about them, as Slack does: "New messages in Acme: 2 DMs, 1 mention", listing up to 10 of them with the sender, the start of the text and a link to each. Mentions include @name, user groups, @channel/@here and the member's notification keywords. Plain channel messages never send one. Someone gets it only when they have had no Parletto tab open and made no request for `PARLETTO_AWAY_MINUTES` (default 30), only about messages at least that old, and only if no Web Push or app notification reached any of their devices since they left. Outside their notification schedule it waits until the window opens. Each organization sends at most one every `PARLETTO_DIGEST_HOURS` (default 24) per member, and the next one lists only what came after. Without SMTP nothing is sent: `parletto:doctor` reports that mail is off, and Settings → Notifications disables the checkbox below and tells members that email is not configured on this server.

Members turn it off in Settings → Notifications ("Email me about unread DMs and mentions when I'm away", on by default) or with "Stop these emails" in the email's footer, which works without signing in. A background job checks every 15 minutes, so it needs the job runner (`SOLID_QUEUE_IN_PUMA=true` or `bin/jobs`, see [DEPLOYMENT.md](../DEPLOYMENT.md#background-jobs-required)).

## Limit seats, organizations and uploads

**Since the release after v0.1.18.** Parletto never limits how many people join an organization, how many organizations someone creates or what they upload. A server that wants to, for a plan or a quota, plugs in its own rules from an initializer, without editing Parletto's files: for example `config/initializers/policies.rb` in a fork, or a file mounted there with Docker.

```ruby
Rails.application.config.after_initialize do
  Rails.configuration.x.membership_policy = SeatPolicy # a class or an instance
  Rails.configuration.x.upload_policy = QuotaPolicy
  # Optional: called, or perform_later for a job class, after each membership change
  Rails.configuration.x.on_membership_change = SeatSyncJob
end

module SeatPolicy
  def self.can_add_member?(organization, user = nil) # user is nil when an invitation is sent to a new address
    return PolicyDecision.allow if organization.users.count < 10
    PolicyDecision.deny("This organization has 10 people, its limit.")
  end

  def self.can_create_organization?(user)
    true # true and false work too; false says "You can't create another organization right now."
  end

  def self.on_membership_change(organization); end # optional
end

module QuotaPolicy
  # kind: :attachment, :voice_clip, :file, :share, :slack_import or :direct_upload
  def self.can_upload?(organization:, user:, byte_size:, content_type:, kind:)
    return PolicyDecision.allow if organization.stored_bytes + byte_size <= 20.gigabytes
    PolicyDecision.deny("This organization has used its 20 GB of files.")
  end
end
```

`can_add_member?` is asked when someone accepts an invitation, joins with an invite link or is added by a Slack or Parletto import, and with no user (or the invitee's existing account) when an owner sends or resends an invitation, so the owner hears of a limit before the invitee does. `can_create_organization?` is asked when anyone creates an organization, after `PARLETTO_SIGNUP`; the first account's setup is always allowed. Bots are not members and are never asked about. `on_membership_change(organization)` runs after a membership is created, removed or changes role, once committed; an error in it is logged and changes nothing. Deleting a whole organization doesn't call it.

`can_upload?` is asked before a file is stored: message attachments and images, voice clips, "Share to Parletto" (also from the Android app), a bot's files and Active Storage's direct upload (`POST /rails/active_storage/direct_uploads`, which needs a signed-in member and is asked with the size and type the client declares). The composer says which kind a file is, so don't rely on it alone. Profile photos, organization icons and custom emoji are not asked about. The Slack import doesn't bring files over, so `:slack_import` isn't asked yet. `organization.stored_bytes` is the total size of the organization's uploaded files; it is one query that sums them each time, so cache it if you ask on every upload.

A refusal shows its reason to the person, exactly as the policy gave it, in the browser and the apps: next to the control that was refused (the composer, the invite form, an expired invitation's Resend, the invite links form, the join and invitation pages), where it stays until dismissed rather than in a toast. The API answers `403` with `{"success": false, "error": "<reason>", "errors": ["<reason>"], "code": "membership_policy"}` (or `"upload_policy"`), and a bot gets its usual `{"success": false, "errors": ["<reason>"]}`. An import stops at the first person refused, keeping the people added before.

## Add links to organization settings

**Since v0.1.20.** A server can list its own pages in the organization settings sidebar, for example a billing page for owners. There are none by default. Set them in an initializer:

```ruby
Rails.configuration.x.organization_settings_links = [
  { label: "Billing", path: "/organizations/:id/billing", roles: %w[owner], web_only: true, icon: "credit-card" }
]
```

- `label` and `path` are required. `:id` in the path becomes the organization's id. The path must start with `/`, and Parletto won't start if a link has no label or path.
- `roles`: the roles that see the link (`owner`, `member`). Without it, every member does. People never receive links their role can't see.
- `web_only: true` hides the link in the iOS and Android apps, for pages such as payments that the apps can't show.
- `icon`: `credit-card`, `settings`, `link` or `shield`; anything else shows `settings`.

The links come after Parletto's own items and before Membership. Each opens its page with a full page load, so the page can be served by your own controller. Set the list directly in an initializer, not in an `after_initialize` block, so it's checked when Parletto starts.
