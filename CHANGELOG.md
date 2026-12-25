# Changelog

All notable changes to Parletto Core are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).
Docker images for each release are published as `ghcr.io/graffic-applications/parletto-core:vX.Y.Z`.

## [Unreleased]

### Security

- Updated the `bootsnap` and `rdoc` gems for GHSA-g89x-j74c-fw84 and GHSA-r7hm-9qmr-qfh4 reported by bundler-audit. No migration. (PCORE-712)

### Added

- "Parletto was updated" toast with a Reload button when the server was redeployed with a newer build than the open page: in the browser, the installed web app and the iOS and Android apps. The page knows its build from a `parletto-build` meta tag. It compares that with the `X-Parletto-Build` header on every `/api/v1` response, and asks the new `GET /api/v1/version` when the app comes back to the foreground and every 15 minutes while it is in view. The page never reloads by itself, the reload stays on the same page and keeps an unsent draft, and a closed toast comes back only for a later build. The build id is the version with the commit (`Parletto.build_id`); an image built without `PARLETTO_REVISION` outside Kamal uses a digest of the front end's Vite manifest instead. No migration. (PCORE-714)
- Links to a server's own pages in the organization settings sidebar: `Rails.configuration.x.organization_settings_links`, a list of links with a label, a path (`:id` becomes the organization's id), the roles that see each one, an icon and a `web_only` flag that hides it in the iOS and Android apps. The organization JSON (`settings_links`) carries only the links for the member's role. None by default, so the sidebar is unchanged. See [docs/self-hosting.md](docs/self-hosting.md#add-links-to-organization-settings). No migration. (PCORE-710)
- Emoji in the composer. Typing `:` and two or more letters of a shortcode (`:thu`) lists the matching emoji, the organization's custom emoji included. Arrow keys and Enter, Tab or a tap put it in, with a custom emoji going in as its `:name:`. A new emoji button opens the reaction picker, custom emoji included, and inserts at the caret. It sits after attach on wider screens and in the "Aa" menu on a phone, so the phone toolbar still fits without scrolling. Every composer has both: channel, DM, thread reply, edit, scheduled message and canvas. The shortcodes are emoji-picker-react's own data, loaded on the first `:`, so no new dependency. No migration. (PCORE-717)

### Fixed

- An image attached in the composer sometimes showed as broken once its upload finished, most often on a fast connection. The preview from the local file could land after the one from the server, which had already released the local file. The preview now always ends on the uploaded image. Main and thread composers alike. No migration. (PCORE-706)

### Changed

- Updated JavaScript and Ruby dependencies (patch and minor versions): `@radix-ui/react-dialog`, `@radix-ui/react-slot`, `@tanstack/react-query`, `lucide-react`, `react-router-dom` and `vite`; `thruster`, `aws-sdk-s3`, `aws-sdk-core` and `debug`. No migration. (PCORE-713)

## [0.1.19] - 2026-12-22

Security updates for the `rubyzip`, `action_text-trix` and `crass` gems, a Mark as read action on browser and installed-app notifications, policy hooks for servers that limit seats, organizations or uploads, and fixes for the organization switcher, the "/" command list, Gboard after attaching a file and the Send later icon. Upgrading from v0.1.18 runs no migrations and needs no configuration changes, and the Android and iOS apps need no new build. See [UPGRADING.md](UPGRADING.md#v0118--v0119).

### Added

- Policy hooks for servers that limit seats, organizations or uploads: `Rails.configuration.x.membership_policy` (`can_add_member?`, `can_create_organization?`, `on_membership_change`) and `Rails.configuration.x.upload_policy` (`can_upload?` with the organization, user, size, content type and kind), plus `Organization#stored_bytes`. By default everything is allowed, as before. Every way of joining an organization (invitation, invite link, Slack and Parletto imports) and of creating one asks the membership policy, as does sending an invitation; every upload (attachments and images, voice clips, Share to Parletto, bots' files, Active Storage direct uploads) asks the upload policy, while profile photos, icons and custom emoji don't. A refusal shows the policy's reason as a normal error, and the API answers 403 with `code` `membership_policy` or `upload_policy`. Active Storage's direct upload route, which the app doesn't use, now needs a signed-in member and has the 50 MB limit. See [docs/self-hosting.md](docs/self-hosting.md#limit-seats-organizations-and-uploads). No migration. (PCORE-702, PCORE-703)
- Mark as read on browser and installed-app (PWA) notifications for messages, like the Android app's. A Web Push notification for a channel message, a DM, a thread reply or a mention now has a "Mark as read" action. Clicking it reads the channel up to that message (or the thread) without opening Parletto; the notification closes, and the badge and the notifications on your other devices clear too. It uses the browser's own session and the usual CSRF check (`GET /api/v1/csrf_token`, then `POST /api/v1/channels/:id/mark_read` or `…/messages/:root/mark_read`), so it needs no new endpoint. If it can't (signed out, offline), the notification comes back silently. Reply is not offered, since most browsers can't type into a notification. A notification already showing before the update has no action. No migration. (PCORE-696)

### Changed

- `bin/upgrade-test all` now also rehearses upgrading from v0.1.18, the latest release, to this version. Development tooling only; nothing changes in the app. No migration.

### Security

- Updated the `action_text-trix` gem to 2.1.21 (GHSA-3p5x-v65h-jx8c, GHSA-9hhj-54w9-5589, GHSA-9r93-g3mq-3hqw, GHSA-gvfx-pgvh-w672, GHSA-jx3j-h6w8-gwh2, GHSA-pwv5-32x7-7276) and the `crass` gem, used by the HTML sanitizer, to 1.0.10 (GHSA-cpc4-vxpc-8mf7, GHSA-r354-rvfx-wqvc). No migration. (PCORE-704)
- Updated the `rubyzip` gem to 3.9.0 ([GHSA-fmhr-2h97-2qjq](https://github.com/advisories/GHSA-fmhr-2h97-2qjq)): before it, reading a zip entry ignored `validate_entry_sizes`, so an entry's declared size did not bound memory. The Slack import was not exposed: it reads entries in 64 KB chunks and stops at its own unzipped-size limit (`SLACK_IMPORT_MAX_MB`), counting the bytes it reads rather than the sizes the zip claims. No migration. (PCORE-707)

### Fixed

- Switching organization in the sidebar sometimes came undone for new tabs: a request the old organization's page had sent before the switch, answered after it, put the old organization back in the browser's session, so a new tab on `/` opened the old one until a full page load. The session cookie is now sent back only by a request that changed the session, so read-only requests no longer rewrite it. The open tab was never affected. No migration. (PCORE-698)
- The "/" command list now opens for a command typed right after a channel opens. A bot's commands and /topic load with the channel, and a name typed before they arrived (such as "/dep" for a bot's /deploy) left the list closed until the next keystroke. The list now filters again when they arrive, as long as the composer still has focus. No migration. (PCORE-687)
- On Android, Gboard kept suggesting words, autocorrecting and capitalising in the composer only until an image or file was attached. Two causes. The composer's remove (x) buttons were added to the editor after the editor had drawn its content, so it never matched what the editor expected. With an attachment in the message, every keystroke redrew the whole message, including the word being typed, and that reset the keyboard. The buttons are now drawn with the content, so typing leaves it alone, on every device. Second, the editor keeps an invisible character right after each attachment, so a word typed next to one started with it and Gboard stopped suggesting. On phones and tablets the caret now starts a new line after an attached file, so the text you type next starts a new line (capitalised, with suggestions). With a mouse the caret stays right after the file. Picking a photo from the attach menu also puts the focus back in the composer. Main and thread composers alike. No migration. (PCORE-701)
- The composer's Send later button and the send button no longer look the same. On a phone, once a send time was set, both showed a clock side by side. Send later now shows the send arrow with a small clock in its corner, and the send button always keeps the plain send arrow. While a time is set, its label still reads "Schedule". The labels and tooltips are unchanged. No migration. (PCORE-700)

## [0.1.18] - 2026-12-17

Reply and Mark as read on the Android app's message notifications, Catch up through your unread channels one card at a time, and a phone long-press message sheet that opens only when you mean it. Upgrading from v0.1.17 runs 1 migration, which adds one column (`native_push_devices.actions`); back up first and see [UPGRADING.md](UPGRADING.md#v0117--v0118). The Android app needs a new build for the notification actions, and older builds keep their plain notifications; the iOS app needs none.

### Added

- Reply and Mark as read on the Android app's message notifications, like Slack's. A notification for a channel message, a DM, a thread reply or a mention has two actions. Reply posts your text as you, the way the composer does: a thread reply's notification replies in the thread, and notifications, webhooks and bots follow as usual. The notification shows the reply was sent, then goes away; if sending fails it says "Couldn't send" and shows your text. Mark as read reads the channel up to that message (or the thread), and the badge and the notifications on your other devices clear too. The app uses its own session and the usual CSRF check. A reply retried after a dropped connection is posted once: the API now honours `Idempotency-Key` for people as well as bots. New for the app: `POST /api/v1/channels/:id/mark_read` (`message_id`; moves the read point forward only) and `GET /api/v1/csrf_token`. Pushes to such a device are FCM data messages that carry the organization, channel, message and thread ids; Web Push payloads get those ids too. **The Android app needs a new build**; older builds keep the notifications they had. One migration (`native_push_devices.actions`).
- Catch up, like Slack's: go through your unread channels and DMs one card at a time. Open it from "Catch up" in the sidebar, under Unreads (it shows while something is unread), or from the Unreads page. Each card shows the channel's unread messages, in the same order as the Unreads page (starred first, then the newest). **Mark as read** reads the channel up to the newest message on the card, so anything that arrives meanwhile stays unread; a card with more than its 20 messages marks the whole channel read. **Keep unread** leaves the badge as it is. Either one moves to the next card. On a phone, swipe right to mark read and left to keep unread; on a computer, use the buttons or the → and ← keys. It ends with "You're all caught up". Muted channels have no badge, so they aren't included, and a channel you read on another device in the meantime is skipped. No new data and no migration.

### Changed

- On a phone, a long press on a message opens its action sheet only when you mean it, like Slack's. The sheet has quick reactions and the emoji picker, Reply in thread, Copy text, Copy link, Pin, and Edit/Delete for your own messages, the same actions and rules as the desktop hover toolbar. It no longer opens on a scroll that starts on a message, while text is selected, or on a link, image, button or reaction, which keep their own long press (a link's or image's menu comes back on iPhone and Android). It opens only at phone width: a long mouse press on the desktop no longer locks page scrolling behind an invisible sheet. Tab stays inside the open sheet, and Escape, the backdrop or the Android back button closes it. The desktop hover toolbar is unchanged. No migration. (PCORE-694)
- `bin/upgrade-test all` now also rehearses upgrading from v0.1.17, the latest release, to this version. Development tooling only; nothing changes in the app. No migration.

## [0.1.17] - 2026-12-17

Share to Parletto from other apps through the system share sheet, in the installed web app and in the Android app, and an Analytics page for organization admins with active members, messages per day, the busiest channels and files. Upgrading from v0.1.16 runs no migrations and needs no configuration changes. The Android app needs a new build to receive shares; the iOS app needs none. See [UPGRADING.md](UPGRADING.md#v0116--v0117).

### Added

- Share to Parletto from other apps, like Slack's "Share to Slack". With Parletto installed as an app from the browser (on Android: Chrome's "Install app"), Parletto appears in the system share sheet for photos, videos, files, links and text. Sharing opens a "Share to…" screen that shows the items and lists your channels and DMs with a search box. The app's service worker keeps what was shared in the browser; the screen then uploads the files the same way the composer does, so nothing reaches the server until you are signed in on that page. Picking a conversation opens it with the text and files already in its composer, not sent yet, so you can add a note and send, or remove an item first. A link shared alone gets its preview as usual. Up to 10 files at once, each under 50 MB, as in the composer; anything left out is named on the screen. The files are stored in your current organization, and once sent they are seen only by the conversation's members, as with any attachment. If you're signed out, sign in and the screen opens with your share. The share sheet reads the web app manifest and needs the service worker, which the installed app now registers when it opens: after upgrading, open the installed app once (or reinstall it) before sharing to it. No migration. ([#710](https://github.com/Graffic-Applications/parletto-core/pull/710))
- The Android app receives shares too: "Share" in Photos, Chrome, Files or any other app lists Parletto for photos, videos, files, links and text, one item or several, and opens the same "Share to…" screen. The app copies the shared files on the phone and the screen uploads them as the composer does, with the same limits (10 files, each under 50 MB, refused by the app and named on the screen). Signed out, sign in and the screen opens with your share. iOS doesn't receive shares yet. **The Android app needs a new build** (new intent filters in its manifest). No migration. ([#713](https://github.com/Graffic-Applications/parletto-core/pull/713))
- Organization analytics for admins, like Slack's workspace analytics. Organization settings → Analytics replaces Insights, and old Insights links lead to it. It shows the number of members, how many joined in the last 30 days, and how many were active today and in the last 7 and 30 days, where active means they posted or read a channel. It charts messages per day over the last 30 days (UTC), split into public channels, private channels and direct messages, and has a table view. It lists the 10 busiest channels in those 30 days: public channels, plus the private channels you are in. Direct messages are only ever a total. It also shows the files shared in messages and the storage they use. Counts only: no message text, file names or per-person counts. Admins only. Anyone else gets 403 from `GET /api/v1/organization/analytics`, and it is for people only, not bots. The numbers are cached for 10 minutes. `GET /api/v1/insights` is unchanged. No migration. ([#712](https://github.com/Graffic-Applications/parletto-core/pull/712))

### Changed

- `bin/upgrade-test all` now also rehearses upgrading from v0.1.15 and v0.1.16, the latest release, to this version. Development tooling only; nothing changes in the app. No migration.
- Dependencies: Puma 8.2.0, Bootsnap 1.27.0, ERB 6.1.0, psych 5.5.4, date 3.7.1, Trix 2.1.21, Radix Dialog 1.3.4, lucide-react 1.91.0, TanStack Query 5.108.7 and Vite 8.4.2; in development and CI only, selenium-webdriver 4.55.0, debug 1.11.2, reline 0.8.0 and ruby/setup-ruby 1.349.0. No migration. ([#708](https://github.com/Graffic-Applications/parletto-core/pull/708))

### Fixed

- Signing in returns you to the page that sent you there more reliably. A background request without a session (the sign-in page's own check, or a tab still open from before) could replace that page, and sign-in then opened the dashboard; now only a page you opened counts. This also brings the "Share to…" screen back after signing in, which also showed behind the channel list on phones until now. No migration. ([#713](https://github.com/Graffic-Applications/parletto-core/pull/713))

## [0.1.16] - 2026-12-17

Your Mentions gets All, Mentions and Reactions filters and lists reactions to your messages, the organization export and import carry channel canvases and their history, and opening a thread on a phone no longer pops up the keyboard. Upgrading from v0.1.15 runs no migrations and needs no configuration changes, and the Android and iOS apps need no new build. See [UPGRADING.md](UPGRADING.md#v0115--v0116).

### Added

- Reactions to your messages, like Slack's Activity tab. Your Mentions now has All, Mentions and Reactions filters at the top; it still opens on Mentions. Reactions lists each reaction someone else added to one of your messages, a bot's too, newest first, 50 at a time with Load older: the emoji (custom emoji included), who reacted, the channel or DM and the start of your message. A row opens the message, in its thread for a reply. All shows your mentions and these reactions together, newest first. Only your own channels and DMs in this organization count, archived ones included, as in search; reactions to messages you deleted, to an app's messages, or your own reactions are not listed. The chosen filter is in the address (`?filter=reactions`), so Back from a message returns to it. Nothing new notifies you or sends a push. `GET /api/v1/activity` (`type` = `all`/`mentions`/`reactions`, `before` = the `next_before` cursor) is for people only, not bots; `GET /api/v1/mentions` is unchanged. No migration. ([#706](https://github.com/Graffic-Applications/parletto-core/pull/706))
- The organization export now includes channel canvases, which it left out until now. Each readable channel carries its canvas: its current text with formatting, version, last editor and when it was saved, and every saved version with who saved it and when. A mention is kept as its "@Name" text. Files in a canvas are listed with a download URL, like a message's, and left out of the text. `parletto:import:parletto` brings the canvas and its history into a channel that has none yet, with the editors mapped to the imported accounts (someone not in the export is left out, like a deleted account), the versions numbered from 1 again and the saved times kept. Its files are counted and skipped, like a message's attachments. A channel that already has a canvas keeps its own, so running it again adds nothing. The summary and the audit log count the canvases. No migration. ([#704](https://github.com/Graffic-Applications/parletto-core/pull/704))

### Fixed

- On a phone, opening a thread no longer puts the caret in its reply composer, so the keyboard doesn't pop up over the thread you came to read; tap the composer when you want to reply. This holds in the Android app, in a narrow browser window and on touch screens such as an iPad, which also covers a channel's or DM's composer and a restored draft there. On a computer, opening a thread still focuses its reply composer. No migration. ([#696](https://github.com/Graffic-Applications/parletto-core/pull/696))

## [0.1.15] - 2026-12-17

Voice clips from the composer, a shared canvas in every channel, and a Files page for everything shared in your channels and DMs; the app also opens straight from this browser's last copy, with no "Loading...". Upgrading from v0.1.14 runs 2 migrations, which add two tables and an index; back up first and see [UPGRADING.md](UPGRADING.md#v0114--v0115). The Android app needs a new build for the microphone.

### Added

- Voice clips, like Slack's. The mic button in the composer (channels, DMs, a new DM and threads) records a voice clip: a timer, Cancel and Send, Esc to cancel, and it stops and sends by itself at 5 minutes. Send attaches the clip and sends the message (with anything you typed) once it has uploaded. The clip goes through the same upload as any file, with the same 50 MB limit, storage and access checks: only people who can read the channel can play or download it, everyone else gets 404. It is stored as the browser recorded it (WebM/Opus in Chrome, Firefox and Android, MP4/AAC in Safari), never converted. In the message it plays inline with play/pause, its length and a waveform to scrub along; every other audio attachment gets the same player. The waveform and length are worked out in the viewer's browser the first time the clip shows. Keyboard and screen readers: the mic, Cancel, Send, play/pause and the waveform (arrow keys move 5 seconds) all have names and take the focus, and starting, cancelling and sending a recording are announced. The Android app now asks for the microphone (`RECORD_AUDIO`) the first time you tap the mic, and needs a new app build for it. The mic button is hidden where the browser can't record; if microphone access is blocked the composer says so and the button stays for another try. MP4 audio (`audio/mp4`, `audio/x-m4a`) and audio types with a codecs parameter now get a player instead of a file link. No migration. ([#690](https://github.com/Graffic-Applications/parletto-core/pull/690))
- Channel canvases, a lighter take on Slack's. Every channel now has Messages and Canvas tabs under its header (DMs don't). The Canvas tab holds one shared document for the channel, written with the same editor as messages: formatting, lists, links and files. It shows who edited it last and when. Any member can edit it, one save at a time; there is no live co-editing. If someone else saved while you were editing, your save is refused and Parletto offers Reload: you see their version, and your own text stays beside it to copy back in. People with the canvas open see "Someone saved a newer version" with a Reload button. History lists every saved version, newest first, with who saved it and when, and opens any of them. Who can see the canvas is the same as who can read the channel's messages: a public channel's canvas shows in its preview, but only members can edit it, and a private channel's canvas is only for its members. An archived channel's canvas is read-only. A canvas can be up to 256 KB. The tab is in the address (`?tab=canvas`), and the tabs work with the arrow keys. `GET`/`PUT /api/v1/channels/:channel_id/canvas` (`PUT` sends `body` and the `version` the edit started from; an older version gets a `409` with the current canvas), `GET /api/v1/channels/:channel_id/canvas/revisions` (20 at a time, `?before=<version>` for the next page) and `GET .../canvas/revisions/:id`, for people only, not bots. A save sends members a `canvas_update` event over the live connection, with only the channel and the new version. Canvases are not in the organization export yet. Migration: two new tables, `channel_canvases` and `channel_canvas_revisions`, and no existing table changes; back up before upgrading as usual (Parletto Pro: take a database dump first). ([#691](https://github.com/Graffic-Applications/parletto-core/pull/691))
- Files, like Slack's. A new Files entry in the sidebar, under People, lists every file shared in the channels and DMs you are in, newest first, 50 at a time with Load more. Each row shows the file (a thumbnail for an image, an icon otherwise), its name, which downloads it, who shared it, where, when and its size. The channel name opens the message the file was shared in, in its thread for a reply. Filters narrow the list to one channel or DM, the files one person shared (pick them by name), or a type: images, videos, audio (voice clips too) or documents. Who sees a file is the same as who can search its message: only your own channels and DMs in this organization, archived ones included, never a private channel or a DM you aren't in. Files in deleted messages, or removed from a message by an edit, aren't listed. `GET /api/v1/files` (`channel_id`, `user_id`, `type` = `images`/`video`/`audio`/`documents`, `before` = the `next_before` cursor) is for people only, not bots. Migration: one new index on `active_storage_attachments`, no table changes, so a page reads only the files it shows. ([#695](https://github.com/Graffic-Applications/parletto-core/pull/695))

### Fixed

- On a phone, the composer's link button opens the link popover above the composer, clear of the keyboard, even when the composer wasn't focused before the tap. Before, the keyboard opened after the popover and the composer moved up underneath it, so the popover covered the composer and its bottom half was hidden behind the keyboard. The popover now follows the composer as the keyboard opens or the screen resizes. ([#694](https://github.com/Graffic-Applications/parletto-core/pull/694))
- Opening or reloading Parletto no longer shows "Loading..." before your organization appears. The page now carries only your user id, and the app draws you, your organization and its sidebar straight from what this browser saved last time, while it checks your session with the server in the background. The server's answer replaces the saved one. If the session has ended, you land on the sign-in page and the saved copy is deleted. The copy is kept per user, so the next person on a shared browser never sees yours, and Logout deletes it. No migration. ([#688](https://github.com/Graffic-Applications/parletto-core/pull/688))
- Editing a message or a scheduled message and clicking Save straight after typing no longer drops the last few characters. The dialogs now wait for the editor to finish writing out what you typed before saving, as the composer and the canvas already do. No migration.

## [0.1.14] - 2026-12-16

Unsent drafts follow you to your other devices, and a link to another message shows that message quoted under it, checked for each viewer. Upgrading from v0.1.13 runs 1 migration, which adds a `drafts` table; back up first and see [UPGRADING.md](UPGRADING.md#v0113--v0114).

### Added

- Drafts follow you to your other devices, as in Slack. Text you type in a channel's, DM's or thread's composer and don't send is saved to the server about a second after you stop typing (and when you leave the composer or the page), and it shows up in the same composer on your phone or another computer, in the sidebar's pencil and on the Drafts page. Sending the message, or emptying the composer, removes it everywhere. A draft from another device fills a composer only when that can't lose anything you are typing: the composer is empty, not focused, or holds just what was last saved. Drafts are private: only your own tabs and devices hear about them, and they are in no search or export. A draft in a channel you left or can no longer read is not shown. The browser's own copy stays, so typing offline still works and is sent once you are back. `GET`, `PUT` and `DELETE /api/v1/drafts` (the current organization, for people only, not bots). Migration: a new `drafts` table, nothing else changes; back up before upgrading as usual (Parletto Pro: take a database dump first). ([#684](https://github.com/Graffic-Applications/parletto-core/pull/684))
- Message unfurls, like Slack's. When a message's first link is a link to another message in the organization (its "Copy link"), the quoted message shows under it: the author's photo and name, the channel or DM, when it was posted, its first four lines and how many files it has. Clicking it opens the message, in its thread if it is a reply. The card is looked up for each person when it shows, never stored or sent over the live connection: someone who can't read that channel right now (a private channel or DM they aren't in, or a public one for a guest) sees only the link, a link to another organization's message is only a link even for someone in both, and a deleted message reads "This message was deleted". The link is never fetched as a web page. The author's × and the "Show link previews" switches work on it as on link previews. Messages have a new `message_unfurl_url` (only the link), and `GET /api/v1/channels/:channel_id/messages/:id/unfurl` answers the card, or `404` when the viewer can't read the message. No migration. ([#685](https://github.com/Graffic-Applications/parletto-core/pull/685))

### Security

- The development tools' nested semver copies are now 6.3.2 and 7.8.6, past the moderate ReDoS advisory [GHSA-rfgr-cjwv-66j6](https://github.com/advisories/GHSA-rfgr-cjwv-66j6), so a plain `npm audit` is clean again. Nothing in the running app used them. ([#687](https://github.com/Graffic-Applications/parletto-core/pull/687))

## [0.1.13] - 2026-12-16

More of Parletto runs from the keyboard and works with screen readers, the notification schedule gets its own hours for each day, bots' slash commands reach outgoing webhooks, and a message's author can remove its link preview, with a switch for organization owners to turn previews off. Upgrading from v0.1.12 runs 2 migrations, which add three columns; back up first and see [UPGRADING.md](UPGRADING.md#v0112--v0113).

### Added

- More of the day runs from the keyboard. Alt+↑ and Alt+↓ (⌥↑ / ⌥↓ on a Mac) open the row above or below the open one in the sidebar, as in Slack; rows in collapsed sections are skipped, and the composer takes the focus in the channel you land on. Esc closes the thread panel and puts the focus back on what opened it (the Reply in thread button, or the channel's composer). Esc in the send later menu, the phone attach menu or a person's card now closes just that and returns the focus to its button, instead of also closing an open thread. The composer's formatting buttons tell screen readers their name and whether they are on (Bold, Italic, the lists…). Keyboard focus shows a plum ring everywhere, in both themes; a mouse click shows none. The keyboard shortcuts list (? or Ctrl/⌘+/) has the new keys. Already there and unchanged: Ctrl/⌘+K to jump to a channel (arrows, Enter, Esc goes back), the composer taking the focus when a channel opens on a computer, ↑ in an empty composer to edit your last message, and the message hover bar reachable with Tab. ([#676](https://github.com/Graffic-Applications/parletto-core/pull/676))
- Notification schedule, Custom: each day now has its own hours, as in Slack. Settings → Notifications → "Notification schedule" → Custom shows one row per weekday with a checkbox and its own from–to (for example 09:00–18:00 Monday to Thursday, 09:00–13:00 on Friday), and a row ending before it starts runs overnight into the next day. The time fields step by 15 minutes. Outside the window nothing changes from before: no Web Push, Android push, browser notification or away email; badges and unreads still count. While notifications are paused, by hand or by the schedule, a small moon shows on your own avatar in the rail and the phone header, and the schedule's pause now reads "Notifications paused by your schedule until 9:00 AM". `GET`/`PATCH /api/v1/users/current` have `notification_schedule_hours` (`[{ "day": 4, "start_minute": 540, "end_minute": 780 }]`, Monday day 0; `[]` clears it), and the organization and personal data exports and the import carry it. Migration: one nullable `notification_schedule_hours` JSON column on users, no backfill; existing schedules are unchanged. ([#679](https://github.com/Graffic-Applications/parletto-core/pull/679))
- Slash commands reach outgoing webhooks. When a member runs a bot's command in a public channel, for example `/deploy prod`, every enabled outgoing webhook of the organization with `/deploy` among its trigger words gets it too, whichever channels the webhook picked. The request is the usual outgoing webhook form with `text` `/deploy prod`, `trigger_word` and `command` `/deploy`, the channel, who ran it, and `command_invocation_id` instead of `message_id`. A JSON `text` answer is posted in that channel, and failures count towards disabling the webhook, as for messages. Commands run in private channels and DMs are never sent, and the bot still gets its `command` event. No migration. See [Slash commands to outgoing webhooks](docs/bots-api.md#slash-commands-to-outgoing-webhooks). ([#681](https://github.com/Graffic-Applications/parletto-core/pull/681))
- Link previews work more like Slack's. The author of a message can remove its preview with the × beside the card, which shows on hover on a computer and always on a phone. The card goes for everyone with the conversation open at once, the message isn't marked edited, and a later edit that keeps the same link doesn't bring it back (a different link gets its own preview). Only the author can do it; anyone else gets a `403` from `DELETE /api/v1/channels/:channel_id/messages/:id/link_preview`. Organization owners get a "Show link previews" switch in Settings → Details, on by default. Off, no page is fetched for the organization's messages and existing previews are hidden, not deleted, whatever each member's own "Show link previews" setting; turning it back on shows them again. Bots' messages get previews like anyone's (see [Post a message](docs/bots-api.md#post-a-message)). Migration: a `link_preview_removed_url` column on messages and a `link_previews_enabled` column on organizations. ([#680](https://github.com/Graffic-Applications/parletto-core/pull/680))

## [0.1.12] - 2026-12-16

The bot platform gets slash commands and message buttons, pinning works like Slack's, new members get a welcome DM from Parletto, attachments can be up to 50 MB, and the message list and sidebar stay put and catch up. Upgrading from v0.1.11 runs 2 migrations, which add three tables and one column; back up first and see [UPGRADING.md](UPGRADING.md#v0111--v0112). If you run your own reverse proxy, let it accept 50 MB request bodies. If you build the Android app yourself, rebuild it for 50 MB keyboard images.

### Added

- Pinned messages now look like Slack's. A pinned message shows "Pinned by <name>" above it on a light yellow tint, in the channel or DM and in threads, and it updates live for everyone in the conversation when someone pins or unpins. Pinning also posts a line such as "Ada pinned a message to this channel" ("…to this conversation" in a DM); unpinning posts none. Like the join and rename lines, it doesn't count as unread or send notifications, and it is covered by the same "Channel activity" setting in Settings → Details. The menu item (More actions on desktop, the long-press menu on phones) now reads "Pin to channel" / "Unpin from channel", or "Pin to conversation" / "Unpin from conversation" in a DM. The header's Pinned list is unchanged. ([#669](https://github.com/Graffic-Applications/parletto-core/pull/669))
- A welcome direct message from Parletto. Whoever creates an organization (including the first account on a new server) gets one with an "Invite your team" link to the Members page and three tips: create a channel, turn on notifications or install the phone app, and Ctrl+K (⌘K on a Mac) to jump anywhere. Whoever joins with an invitation or an invite link gets a shorter one naming the organization and the channels they are in. Parletto is a built-in sender, not an account: it can't log in, isn't listed with the members, and its DM takes no replies (the composer gives way to a note). The DM counts as unread like any other but sends no push notification or email, and nothing leaves the server. Organizations and members created by seeds or scripts get none. The words are in `app/services/welcome_copy.rb`. No migration. ([#672](https://github.com/Graffic-Applications/parletto-core/pull/672))
- A "New messages ↓" pill in channels and DMs, like the thread panel's "New replies ↓". When someone else's message arrives while you are scrolled up to older messages, the list now stays where you are instead of jumping to the bottom, and the pill shows just above the composer. Clicking it scrolls to the newest message. It goes away once you reach the bottom, whether you click it or scroll there yourself. Near the bottom the list follows new messages as before, and your own messages always scroll into view without a pill. The open channel is still marked read as messages arrive. ([#674](https://github.com/Graffic-Applications/parletto-core/pull/674))
- Slash commands for bots, like Slack apps': a bot registers commands with its token (`PUT /api/v1/bot/commands` with `[{ "name": "deploy", "args": "[env]", "hint": "Deploy to an environment" }]`, `GET` to list them, `DELETE /api/v1/bot/commands/:name`), and people in a channel or DM the bot is in see them when they type `/`, after the built-in commands, with the bot's name on the right. Running one (`/deploy prod`) posts no message: the box clears, "Sent /deploy to Deploybot" shows for a moment, and the bot gets a `command` event in `GET /api/v1/bot/events` with the new `commands_after` cursor, which works like `reminders_after`. Names are unique in the organization and can't be a built-in's; a bot has at most 25. Migration: new `bot_commands` and `command_invocations` tables. See [Slash commands](docs/bots-api.md#slash-commands). Delivering commands to outgoing webhooks is not part of this yet. ([#673](https://github.com/Graffic-Applications/parletto-core/pull/673))
- Buttons on bot messages, like Slack apps': a bot posts a message or thread reply with up to 5 buttons (`"buttons": [{ "id": "approve", "label": "Approve", "style": "primary" }]`, styles `primary`, `danger` and `default`), and people see them under the message in channels, DMs and threads. A click records the person's choice (clicking another button replaces it), everyone sees "Ada chose Approve" under the buttons right away, and the bot gets a `button_click` event in `GET /api/v1/bot/events` with the new `clicks_after` cursor, which works like `reactions_after`. The bot can replace or remove its buttons with `PATCH` once it has acted, without marking the message edited. Messages in the API now have `buttons` and `button_choices`. Migration: a `buttons` column on messages and a new `button_clicks` table. See [Buttons](docs/bots-api.md#buttons). Clicks are not delivered to outgoing webhooks. ([#677](https://github.com/Graffic-Applications/parletto-core/pull/677))

### Changed

- Attachments can be up to 50 MB each, up from 5 MB: a file in a message, a thread reply, a new DM, an edit, or a bot's `files[]`. A bigger file gets "File size must be less than 50MB" in the composer and from the API. Profile photos, organization logos and bot avatars keep their 5 MB limit. The Docker image now sets Thruster's `HTTP_READ_TIMEOUT` and `HTTP_WRITE_TIMEOUT` to 300 seconds; with Thruster's 30-second default, an upload or a download that took longer than that was cut off (a 50 MB file needs more than 13 Mbit/s to fit in 30 seconds). Uploads are checksummed in chunks and bot downloads are sent in chunks, so a 50 MB file is never held in memory whole. If you run your own reverse proxy in front of the container, it must accept 50 MB request bodies (nginx: `client_max_body_size 50m;`). No migration. The Android app takes keyboard images up to 50 MB (was 25 MB) from its next build.

### Fixed

- The sidebar's channel and DM lists and the inbox (the bell) of a page left open (a phone that was asleep, a tab in the background, the Android or iOS app) now catch up when you come back to it, without a reload; before, a channel you were added to or one that was renamed while the page missed the live update could stay missing or keep its old name until you reloaded, while its unread badge already counted it. They are fetched again when the tab is shown again, the window is focused or the app comes back to the foreground, with the lists of people and at most every 30 seconds, as one round of requests. A reconnect of the live connection already fetched them, and the open channel and thread already caught up on the messages, edits and deletes made meanwhile. ([#671](https://github.com/Graffic-Applications/parletto-core/pull/671))

## [0.1.11] - 2026-12-16

Composer and phone polish, lists that keep up with other devices and new members without a reload, and a day-two operations guide at [docs/operations.md](docs/operations.md). Upgrading from v0.1.10 runs no migrations and needs no configuration changes, and the Android and iOS apps need no new build. See [UPGRADING.md](UPGRADING.md#v0110--v0111).

### Added

- [docs/operations.md](docs/operations.md), a guide to running Parletto day to day: what a healthy install looks like after a week of use (the doctor, memory, container logs, disk, background jobs), what to do on a 5xx or a stuck job, what a planned restart costs and when to resize, with the numbers measured in a soak of the published v0.1.10 image on SQLite and PostgreSQL. ([#656](https://github.com/Graffic-Applications/parletto-core/pull/656), [#657](https://github.com/Graffic-Applications/parletto-core/pull/657))
- A "New replies ↓" pill in the thread panel. When someone else replies while you are scrolled up to older replies, the panel still stays where you are, and the pill shows above the reply box; clicking it scrolls to the newest reply. It goes once you reach the bottom. It doesn't show for your own replies, or when you are already at the newest reply (the panel scrolls on to the new one there). ([#661](https://github.com/Graffic-Applications/parletto-core/pull/661))
- Copy text in a message's menu, next to Copy link: in the More actions menu on desktop and the long-press menu on phones, in channels, DMs and threads. It copies the message's text as it reads (mentions as `@Name`, a line per paragraph or list item, line breaks kept) without formatting or attachments, and says "Text copied". Deleted messages and messages with only attachments don't offer it. Where the browser has no clipboard API (plain HTTP, older Android WebViews) it falls back to the older copy command. ([#659](https://github.com/Graffic-Applications/parletto-core/pull/659))
- Typing `> ` at the start of a line in the composer (channels, DMs, threads) turns the line into a quote, the way `* `, `- `, `1. ` and ```` ``` ```` start lists and code blocks; one undo brings the typed `> ` back. Quotes show a bar on their left in the composer and in sent messages. ([#662](https://github.com/Graffic-Applications/parletto-core/pull/662))

### Changed

- The README's steps to restore on a new server cover the prebuilt image as well as a clone, and say to install the release the backup was made on, with the saved `.env` in place of a new one. ([#653](https://github.com/Graffic-Applications/parletto-core/pull/653))
- On phones (below 640px wide) the empty message box is two lines tall instead of one, in channels, DMs and threads. It still grows as you type, up to the same height as before, and the newest message stays in view above it. Wider screens are unchanged. ([#667](https://github.com/Graffic-Applications/parletto-core/pull/667))

### Fixed

- Someone who joins the organization or a channel while your composer is open can now be @-mentioned right away; before, typing "@" and their name showed "No members found" until you reloaded the page. Joining or leaving a channel (however it happens: joining, Add people, a new channel or DM, an invitation, an invite link, the default channels), joining or leaving the organization, and creating or changing a user group now tell the people who can see the list. Their "@" suggestions, Members list and Add people dialog fetch it again, and the message only carries ids. Adding many people at once, or an import, sends one update. A page coming back to the foreground (a tab, the Android or iOS app) also fetches the lists again, and so does opening "@" on a list more than a minute old, which keeps showing the old list until the new one arrives. ([#668](https://github.com/Graffic-Applications/parletto-core/pull/668))
- The organizations switcher of a page left open (a phone, another tab, the Android or iOS app) now keeps up with organizations created, joined, left, renamed or deleted elsewhere, without a reload; before, a new organization only showed after reloading. The server tells each of your open tabs and devices when your organizations change, and the list is also fetched again when you come back to the page (the tab shown again, the window focused, the app back in the foreground) or its live connection reconnects, at most every 30 seconds. If you are inside an organization you were removed from, the page says "You're no longer a member of that organization" and opens your own. ([#666](https://github.com/Graffic-Applications/parletto-core/pull/666))
- On phones (below 640px wide) the composer's formatting toolbar fits on one row; before, it scrolled sideways under a thin scrollbar. Bold, italic, strikethrough, code and the two list buttons now open from one "Aa" button in a small popover above the toolbar. Link, attach, Create poll, Send later and send stay in the row. The buttons keep their names, Tab reaches "Aa", Enter or Space opens it and moves into it, the arrow keys (or Tab) move between the buttons, and Escape closes it and returns to "Aa". Keyboard shortcuts (Cmd/Ctrl+B, I) and the typed `* `, `- `, `1. `, ```` ``` ```` and `> ` shortcuts work as before. Wider screens keep the full toolbar. ([#665](https://github.com/Graffic-Applications/parletto-core/pull/665))
- Opening the app (a reload, a new tab, the Android or iOS app) no longer shows "Loading organization..." every time. The browser keeps the signed-in person's organizations and the organization's channel and DM lists from last time, so the page and sidebar show at once and the server is asked again in the background; its answer replaces them, and an organization you have left still says "You're no longer a member of that organization" and opens your own. The spinner only shows the first time, for an organization this browser hasn't seen you in, or after signing out. What is kept belongs to one person: Logout, a signed-out session or the next person signing in on the same browser removes it. ([#664](https://github.com/Graffic-Applications/parletto-core/pull/664))
- Picking a time in the composer's Send later menu no longer schedules the message on the spot. It sets the time: a "Scheduled for <time>" chip shows above the composer (click it to change the time, × to go back to a normal send), the Send later button turns plum, and on phones the send button becomes a clock labelled Schedule. Keep typing, then press Enter or the send button to schedule the message; the chip clears once it is scheduled. On phones the app's toasts now show at the top of the screen instead of over the composer, and the "Scheduled for" toast closes after 2 seconds or with one tap on its ×. ([#663](https://github.com/Graffic-Applications/parletto-core/pull/663))
- Clicking or tapping someone's profile picture again now closes their profile popover; before, only a click elsewhere did. A click on a message avatar (channels, threads, DMs, your own) keeps the popover open after the pointer leaves, until the next click on that avatar, a click elsewhere or Escape. Opening another person's popover closes the open one. ([#660](https://github.com/Graffic-Applications/parletto-core/pull/660))
- After `bin/restore`, the Last backup line of `parletto:doctor` and Server health said no backup made with `bin/backup` was on record and blamed older copies of `bin/backup`. `bin/restore` now records which backup it restored, and the line says `Restored from the <YYYYMMDD-HHMMSS> backup ...; no backup made on this server since` (a WARN) until the first `bin/backup` there. Restoring with an older copy of `bin/restore` still shows the old message. ([#654](https://github.com/Graffic-Applications/parletto-core/pull/654))
- On a fresh install, the Last backup line of `parletto:doctor` and Server health blamed older copies of `bin/backup` for the missing backup. A server whose first user is less than 2 days old now reads `No backup yet on this server.` (still a WARN); older servers with no backup on record keep the hint about older copies of `bin/backup`. ([#658](https://github.com/Graffic-Applications/parletto-core/pull/658))

## [0.1.10] - 2026-12-14

A media picker for the attach button on phones, and the first release with a prebuilt `linux/arm64` image. Upgrading from v0.1.9 runs no migrations and needs no configuration changes; on an arm64 host, remove `DOCKER_DEFAULT_PLATFORM=linux/amd64` from `.env`. See [UPGRADING.md](UPGRADING.md#v019--v0110). If you build the Android app yourself, rebuild it.

### Added

- A media picker for the composer's attach button on phones and tablets. Instead of the Files app (on Android), the button opens a menu: Photos & videos opens the phone's photo and video picker (the Android Photo Picker, with recent photos and multi-select), Camera takes a photo, and File picks any file. A picked GIF is sent as it is and keeps animating. With a mouse the button still opens the file dialog. For Camera to open the camera in the Android app, the app needs a new build; until then it opens the photo picker. ([#645](https://github.com/Graffic-Applications/parletto-core/pull/645))
- The prebuilt image is published for `linux/arm64` as well as `linux/amd64`, starting with this release: Apple Silicon Macs and ARM servers pull a native image and no longer need `DOCKER_DEFAULT_PLATFORM=linux/amd64` in `.env` (remove it when you upgrade). v0.1.9 and older stay `linux/amd64` only. ([#648](https://github.com/Graffic-Applications/parletto-core/pull/648))

## [0.1.9] - 2026-12-14

Switching organizations reopens your last channel there, notifications close once their message is read, Gboard GIFs and stickers in the Android app, and timestamps with the year. Upgrading from v0.1.8 runs 1 migration, which adds one column; back up first and see [UPGRADING.md](UPGRADING.md#v018--v019). If you build the Android app yourself, rebuild it.

### Added

- GIFs, stickers and Emoji Kitchen images from the Gboard keyboard go into messages and thread replies in the Android app, along with images from Gboard's clipboard strip. They upload and send like an attached file, and a GIF keeps animating. Before, Gboard said the app "doesn't support image insertion here". In any browser, pasting an image file, or HTML holding only an image (for example one copied from a web page), attaches the image instead of linking to the other site. Text from the keyboard (voice typing, autocorrect, suggestions) is inserted as before. Chrome on Android doesn't pass keyboard images to web pages yet; the composer takes them once it does. The Android app needs a new build. ([#641](https://github.com/Graffic-Applications/parletto-core/pull/641))

### Changed

- Switching to another organization reopens the channel or DM you last had open there, on any device, instead of its home. Pages for the whole organization (mentions, saved, drafts, settings) still open the same page in the other one, and a notification or link still opens its own message. If that channel was deleted or archived, or you left it, you get the organization's home as before. Runs 1 migration, which adds `last_channel_id` to `organization_memberships`. ([#639](https://github.com/Graffic-Applications/parletto-core/pull/639))
- A message's notifications close on every device and browser once you have read it, however you got there: opening the channel, DM or thread, or "Mark all read", not only by tapping the notification. A notification for a message that arrived after you read stays. A device closes them the next time Parletto is open on it. ([#643](https://github.com/Graffic-Applications/parletto-core/pull/643))
- Clicking your own profile picture on a message, or your own row in People, opens your profile card, with an Edit profile button that goes to Settings → About. Before, it did nothing. ([#640](https://github.com/Graffic-Applications/parletto-core/pull/640))
- Message times show the year for messages from an earlier year, for example "Mar 4, 2024 at 3:45 PM", so imported history no longer reads like this year. ([#642](https://github.com/Graffic-Applications/parletto-core/pull/642))

## [0.1.8] - 2026-12-14

Invitation notifications and invite links that open the apps, an organization per tab, and messages grouped by sender. Upgrading from v0.1.7 runs 1 migration, which adds one table; back up first and see [UPGRADING.md](UPGRADING.md#v017--v018). The new `APP_LINKS_*` variables are optional.

### Added

- Invite links open the mobile app. On a phone with the app installed, the invitation email's `/invitations/…` link (and the `/login` and `/signup?invitation_token=…` links of emails sent before it) and shareable `/join/…` links open the app on that page instead of a browser, Gmail's in-app browser included. Without the app they still open the web page. The server serves `/.well-known/assetlinks.json` (Android App Links) and `/.well-known/apple-app-site-association` (iOS Universal Links) from the new `APP_LINKS_ANDROID_PACKAGE`, `APP_LINKS_ANDROID_CERT_SHA256` and `APP_LINKS_IOS_APP_IDS` variables; without them both are 404s and nothing changes. An Android build takes its link host from `defaultUrl` or `-PparlettoAppLinkHost`; iOS needs the Associated Domains capability. See [docs/mobile.md](docs/mobile.md#links-that-open-the-app). ([#627](https://github.com/Graffic-Applications/parletto-core/pull/627))
- Notifications for invitations to another organization. When someone who already has an account is invited (or the invitation is resent), a bell in the organization rail (and in the phone's top bar) shows a badge, a toast says who invited them, and their browsers and iOS/Android apps get a push, "You were invited to join Acme". The bell and the push open a new Notifications page, `/notifications`, which lists pending invitations with Accept and Decline, whichever organization is open. Declining deletes the invitation, so an owner can invite again, and the audit log records who declined. Runs 1 migration, which adds the `user_notifications` table. Invitation emails are now matched without regard to case or surrounding spaces. ([#626](https://github.com/Graffic-Applications/parletto-core/pull/626))

### Changed

- After signing in on a new device, a small pop-up offers "Turn on notifications" once, in browsers and now in the iOS and Android apps too (it replaces the sidebar card). Nothing asks the browser or phone for permission until "Turn on" is tapped, which runs the same steps as Settings → Notifications; "Not now" keeps it away on that device. It isn't shown where notifications are already on, unsupported, or blocked. ([#635](https://github.com/Graffic-Applications/parletto-core/pull/635))
- Consecutive messages from the same person within 5 minutes are grouped under one name and profile picture, as in Slack; the time shows when you hover a continued message. Bots, webhooks, system messages, thread roots with replies and the "New messages" divider start a new group. ([#633](https://github.com/Graffic-Applications/parletto-core/pull/633))
- Each browser tab (and the app) keeps its own organization: a tab left in one organization keeps working there after another tab switches to a different one, instead of asking for the first organization's channels under the second and filling the log with 404s. A link to a channel of another of your organizations opens it in that organization. ([#629](https://github.com/Graffic-Applications/parletto-core/pull/629))
- The members page's "Copy invitation link" and the message shown when no invitation email could be sent now give the `/invitations/…` link, so an invitee who already has an account isn't sent to the sign-up form. ([#634](https://github.com/Graffic-Applications/parletto-core/pull/634))

### Fixed

- A message that arrives live, or a thread reply also sent to the channel, now shows the sender's profile picture right away instead of only after reopening the app. A profile picture that fails to load shows the sender's initial instead of a blank. ([#631](https://github.com/Graffic-Applications/parletto-core/pull/631))
- The invitation email's link no longer shows the login screen to someone who is already signed in. It opens a page for that invitation: signed in with the invited email, one click joins the organization; signed in as someone else, it says which email the invitation is for; signed out, logging in comes back to the page (sign-up with the invitation joins as before). Opening `/login` while signed in now goes into the app, so invitation emails already sent work too. ([#625](https://github.com/Graffic-Applications/parletto-core/pull/625))
- Documents posted in a channel open for its other members in the iOS and Android apps. Their links now go through the server (`/uploads/…`), which checks the session and redirects to a short-lived signed URL, so they also open in the browser sheet the apps use; before, the assets CDN answered `Unauthorized`. Members previewing a public channel can open its files too. ([#628](https://github.com/Graffic-Applications/parletto-core/pull/628))
- Tapping a notification for a message in another organization switches to that organization and opens the message (or its thread), instead of a blank "Channel not found". For an organization you have left, it opens your home with a note. ([#630](https://github.com/Graffic-Applications/parletto-core/pull/630))
- The Unreads badge always matches the Unreads page: reading a channel on one device or tab now clears its count on all of them. ([#632](https://github.com/Graffic-Applications/parletto-core/pull/632))

## [0.1.7] - 2026-12-13

Code blocks styled like GitHub's, and an open thread that keeps new replies in view. Upgrading from v0.1.6 runs no migrations and needs no configuration changes; see [UPGRADING.md](UPGRADING.md#v016--v017).

### Added

- Android release builds: `mobile/scripts/build-android-release.sh VERSION_CODE` builds a signed App Bundle (AAB) for a Google Play upload with your own upload key, from `mobile/android/keystore.properties` or the `PARLETTO_KEYSTORE_*` variables, and prints the upload certificate's SHA-256. Without a key `bundleRelease` stays unsigned and never falls back to the debug key. Android notifications now show a one-colour Parletto icon in the status bar instead of a grey square. See [mobile/README.md](mobile/README.md#release-build-android). ([#618](https://github.com/Graffic-Applications/parletto-core/pull/618))

### Changed

- Code blocks look like GitHub's, in the message box and in sent messages: a tinted background with a border and rounded corners, a smaller monospace font, and long lines that scroll inside the block instead of widening the message. Also in the dark theme. ([#620](https://github.com/Graffic-Applications/parletto-core/pull/620))
- The README's quick start now starts with the prebuilt image, which is public at `ghcr.io/graffic-applications/parletto-core` for v0.1.3 and later, and pins a release with `PARLETTO_IMAGE` in `.env`. Building from source is still there, for `main` and for a native arm64 image. ([#621](https://github.com/Graffic-Applications/parletto-core/pull/621))

### Fixed

- An open thread now shows new replies as they arrive. It opens on the newest reply (or on the "New replies" divider), and when someone else replies while you're at the bottom it scrolls to the reply; before, a reply to a thread taller than the panel was added out of view and looked missing until a reload. If you have scrolled up to read older replies, it stays where you are. ([#622](https://github.com/Graffic-Applications/parletto-core/pull/622))

## [0.1.6] - 2026-12-13

Report and block, and markdown shortcuts in the message box. Upgrading from v0.1.5 runs 1 migration, which adds two tables; back up first and see [UPGRADING.md](UPGRADING.md#v015--v016).

### Added

- Report and block, as the App Store and Google Play require of chat apps. "Report message" in a message's menu and "Report" on a profile send a report, with an optional reason, to the organization's owners, who get a notification and review reports in Organization Settings → Reports, where they delete the message (also in a DM they are not in), remove the member or mark the report resolved. "Block" in a message's menu or on a profile collapses that person's messages for you and stops their DMs and group DMs from reaching you (no notification, unread count, mention, push or away email); they aren't told, and the organization's owners' DMs still arrive. Unblock from the same places or Settings → Blocked people. Bots can block and report too: see [Block or report someone](docs/bots-api.md#block-or-report-someone). Runs one migration, which adds two tables. ([docs/security.md](docs/security.md#reporting-and-blocking))
- Markdown shortcuts in the message box: typing ``` at the start of a line starts a code block, "1. " a numbered list, and "* " or "- " a bulleted list. One undo (Cmd/Ctrl+Z) right away brings back the typed characters; the same characters elsewhere on a line stay text.

### Fixed

- After you open a thread from a notification (Web Push, the iPhone home-screen app or the mobile apps), the Threads count in the Activity sidebar now drops without a reload. ([#614](https://github.com/Graffic-Applications/parletto-core/pull/614))

### Security

- websocket-driver 0.9.2 for two high-severity advisories in which a client could exhaust the server's memory over its Action Cable connection ([GHSA-xr87-hm5c-qpwp](https://github.com/advisories/GHSA-xr87-hm5c-qpwp), [GHSA-q3c8-h5pg-2836](https://github.com/advisories/GHSA-q3c8-h5pg-2836)). ([#605](https://github.com/Graffic-Applications/parletto-core/pull/605))
- Rack 3.2.9 for two multipart parsing advisories ([GHSA-frgv-948x-h96g](https://github.com/advisories/GHSA-frgv-948x-h96g), [GHSA-r243-pfwh-7rpx](https://github.com/advisories/GHSA-r243-pfwh-7rpx)), DOMPurify 3.5.1 ([GHSA-qm7q-q8h9-jg8q](https://github.com/advisories/GHSA-qm7q-q8h9-jg8q), in its `SAFE_FOR_TEMPLATES` mode, which Parletto doesn't use) and addressable 2.10.0 (two regular-expression slowdowns in URI templates, [GHSA-jrfq-gw62-2f3j](https://github.com/advisories/GHSA-jrfq-gw62-2f3j), [GHSA-h78h-gj97-g737](https://github.com/advisories/GHSA-h78h-gj97-g737)). ([#603](https://github.com/Graffic-Applications/parletto-core/pull/603), [#604](https://github.com/Graffic-Applications/parletto-core/pull/604), [#595](https://github.com/Graffic-Applications/parletto-core/pull/595))
- Dev-only lock bumps: cross-spawn 7.1.2, ws 8.23.1, minimatch 11.0.10 and, in the mobile shell's build tools, tar 8.0.5 (not shipped in the image).

### Dependencies

- Puma 8.1.4, pg 1.7.1, image_processing 2.3.1, aws-sdk-s3 1.247.0, rubyzip 3.7.1, lucide-react 1.88.0, TanStack Query 5.108.6 and Vite 8.4.1.

## [0.1.5] - 2026-11-30

A security release for v0.1.4. Upgrading from v0.1.4 runs no migrations and needs no configuration changes; see [UPGRADING.md](UPGRADING.md#v014--v015).

### Security

- The JSON answer to signing up (and to setting up a new server) no longer includes the account's password hash and two-factor columns; its `user` object is now just `id`, `name` and `email`. It only ever went to the person's own browser, and nothing changes for people. A User rendered as JSON anywhere now always leaves those columns out.

### Dependencies

- Puma 8.1.3, a security patch release: request and error log lines escape control characters and invalid UTF-8 ([GHSA-rhp6-mwcq-4p4c](https://github.com/advisories/GHSA-rhp6-mwcq-4p4c), [GHSA-9v95-fm6g-2gj5](https://github.com/advisories/GHSA-9v95-fm6g-2gj5)), and its other fixes cover TLS binds certified by the `localhost` gem, absolute-form request paths and the control server, none of which Parletto uses. Also aws-sdk-s3 1.245.2, selenium-webdriver 4.54.0, lucide-react 1.80.0, TanStack Query 5.108.4 and React Router 7.18.7.

## [0.1.4] - 2026-11-30

A security release for v0.1.3. Upgrading from v0.1.3 runs no migrations and needs no configuration changes; see [UPGRADING.md](UPGRADING.md#v013--v014).

### Security

- API writes made with the browser's session cookie now need the page's CSRF token (`X-CSRF-Token`), as forms already did; without it they are a `422` `{"success":false,"errors":["Your session expired. Please try again."]}`. Before, any site a signed-in member visited could post, edit or delete in their name through `/api/v1`. The web and mobile apps already send the token, and requests with a bot token (`Authorization: Bearer pbot_…`) are not affected. A custom client or script that calls `/api/v1` with the session cookie instead of a bot token must now send `X-CSRF-Token`, read from the page's `csrf-token` meta tag, or switch to a bot token. ([#585](https://github.com/Graffic-Applications/parletto-core/pull/585))
- The "Set up two-factor sign-in" page now ignores a `return_to` with a tab, newline, space or backslash, which a browser could read as another site's address (`/\t/evil.com` is `//evil.com` to it), and goes to the organization instead. Rails already refused to redirect there, so these addresses never left the site; they returned an error page instead. ([#587](https://github.com/Graffic-Applications/parletto-core/pull/587))
- websocket-driver is updated from 0.8.2 to 0.9.1 for [GHSA-pf93-24xc-xgxc](https://github.com/advisories/GHSA-pf93-24xc-xgxc) (Critical): a crafted WebSocket message from any connected client could corrupt messages or stall the Action Cable connection handler. ([#589](https://github.com/Graffic-Applications/parletto-core/pull/589))
- Pasting HTML into the composer can no longer run script. Clipboard HTML, which any page can set, was parsed in a live element, where an `<img onerror>` in it ran in Parletto's origin, and only the production Content Security Policy stopped it. Pasted HTML, the composer's own HTML when a message is sent and saved drafts are now parsed in an inert document that loads and runs nothing. What is pasted, saved and sent is unchanged. ([#584](https://github.com/Graffic-Applications/parletto-core/pull/584))
- Hardening: the remaining places that parsed HTML in a live element, draft previews, the `/shrug` and `/me` commands and system messages, use the same inert parse. None of them was known to be exploitable. ([#586](https://github.com/Graffic-Applications/parletto-core/pull/586))

## [0.1.3] - 2026-11-28

Upgrading from v0.1.2? Read [UPGRADING.md](UPGRADING.md#v012--v013) first: 60 migrations run on the first boot.

Bot authors: the changes that need a client update are marked **Breaking for bot clients** and listed with what to change in [Breaking changes and upgrade notes](docs/bots-api.md#breaking-changes-and-upgrade-notes).

### Added

- Link previews show the page's image as a small thumbnail. Parletto fetches the `og:image` once, with the same safety checks as the preview itself (PNG, JPEG, GIF or WebP, up to 2 MB), and serves its own 128 px copy, so reading a message never contacts the linked site. ([#507](https://github.com/grafficmedia/parletto-core/pull/507))
- A fresh install opens on "Set up Parletto", one page that creates the admin account and the first workspace. The README's [Your first 10 minutes](README.md#your-first-10-minutes) walks through the rest. ([#459](https://github.com/grafficmedia/parletto-core/pull/459))
- [docs/sizing.md](docs/sizing.md): measured capacity of a SQLite install, what slows down first, and the settings and limits that matter. ([#475](https://github.com/grafficmedia/parletto-core/pull/475))
- iOS and Android apps: a Capacitor shell under `mobile/` that opens your server, with an in-app browser for links, Android back, reconnect catch-up and an offline screen. See [docs/mobile.md](docs/mobile.md). ([#451](https://github.com/grafficmedia/parletto-core/pull/451), [#452](https://github.com/grafficmedia/parletto-core/pull/452), [#458](https://github.com/grafficmedia/parletto-core/pull/458), [#467](https://github.com/grafficmedia/parletto-core/pull/467))
- After a lost connection, an open channel or thread also catches up on edits and deletes made in the meantime, including another person's edit of the thread's first message. ([#465](https://github.com/grafficmedia/parletto-core/pull/465), [#471](https://github.com/grafficmedia/parletto-core/pull/471))
- The message hover bar keeps the quick reactions and Reply in thread, moves everything else into a "More actions" menu, and has tooltips. ([#423](https://github.com/grafficmedia/parletto-core/pull/423))
- Cmd/Ctrl+K with text selected in the composer opens the link popover. ([#430](https://github.com/grafficmedia/parletto-core/pull/430))
- `THIRD_PARTY_NOTICES.md` and a named holder in `LICENSE`. ([#426](https://github.com/grafficmedia/parletto-core/pull/426))
- [UPGRADING.md](UPGRADING.md) is the upgrade guide for Docker Compose installs: how to tell whether you are up to date, back up, pull or build, start, check, pin a version tag instead of `latest` and roll back, with notes for each version from v0.1.1 through v0.1.2 to v0.1.3 (what the first boot migrates and prints, and what changes afterwards). It replaces the README's Upgrade section. **Upgrading from v0.1.2 or earlier? Read it first.**
- `parletto:doctor` has a `Version` line that compares this version with the latest release on GitHub: `WARN` when a newer one is out, `OK` otherwise. When it can't ask GitHub (no network, a timeout, a rate limit, or the 404 while the repository is private) it says `Could not check for a newer release` and stays `OK`, so it never fails the doctor. It is one anonymous request with a 3-second timeout, made only when the doctor runs, and nothing else in Parletto checks for updates. `PARLETTO_UPDATE_CHECK=0` or `PARLETTO_DOCTOR_OFFLINE=1` skips it. The `Migrations` line now counts the pending migrations and names the first ones, for example `FAIL  Migrations  2 pending migrations (20261119140000, 20261119153000)`, and says to restart the container or run `bin/rails db:migrate`.
- Reporting a problem takes one paste. `parletto:doctor` starts with a header naming the version and commit, Ruby, Rails, the Node that built the front end, the SQLite or PostgreSQL version, the architecture and the install method (Docker Compose, `docker run`, Kamal or from source), and replaces email addresses with `c***@example.com` unless `REDACT=0` (its old Version line is gone). Settings shows the commit next to the version, for example `Parletto v0.1.2+unreleased (9f9baa1)`, with a "Report a problem" link to the bug report template (`PARLETTO_REPORT_PROBLEM_URL` points it elsewhere). The image records the commit from the `PARLETTO_REVISION` build arg, which `docker-compose.yml` passes on, in `BUILD_INFO`. The README's new [Something not working?](README.md#something-not-working) section and the shorter bug report template ask for the doctor output, the install method, the browser, the steps and a screenshot.
- Away emails, as in Slack: a member who missed direct messages or mentions (@name, user groups, @channel/@here, keywords) while Parletto was closed, and whom no push reached, gets one email per organization listing up to 10 of them with a link to each, subject "New messages in <org>: 2 DMs, 1 mention". Only after 30 minutes away (`PARLETTO_AWAY_MINUTES`) and at most once every 24 hours (`PARLETTO_DIGEST_HOURS`); plain channel messages never send one, and nothing is sent without SMTP. Settings → Notifications has "Email me about unread DMs and mentions when I'm away" (on by default), and the email's "Stop these emails" link turns it off without signing in. `GET /api/v1/users/current` has `away_digest_enabled`, which `PATCH` changes.
- The owner's "Get started" card ticks steps on real outcomes. "Invite your team" is done once someone else has joined, not when an invitation or invite link exists, and shows how many invitations are pending until then. On a server without SMTP (the same check as `parletto:doctor`) it adds "Set up email so invitations and password resets reach people", linking to [Email (SMTP)](DEPLOYMENT.md#email-smtp), ticked once SMTP is configured. "Turn on notifications" is ticked when the browser in use has a Web Push subscription and links to Settings → Notifications, so the card never asks for the permission itself. Order: invite, email, channel, first message, notifications, icon. Each step is recorded in the new `organization_get_started_steps` table, with the time its outcome happened, so `SELECT step, COUNT(*), COUNT(completed_at) FROM organization_get_started_steps GROUP BY step` shows where new organizations stall. `GET /api/v1/dashboard`'s `get_started` adds `pending_invitations`, `set_up_email` (null when not listed) and `notifications`.
- New members are offered notifications: a "Turn on notifications" card in the sidebar asks for the browser's permission and subscribes that device to Web Push in one click, so pop-ups and pushes work without a visit to Settings → Notifications. It shows once per device, only where push can work (HTTPS and a browser that supports push, permission not asked yet, the Home Screen app on iOS) and "Not now" hides it on that device.
- The iOS and Android apps can notify: Settings → Notifications in the app turns on notifications for that device, with the same rules as Web Push (channel posts and thread replies reach the phone whenever the app is not in the foreground). Tapping one opens its channel or thread, and the iOS icon badge shows the unread count. The server sends through APNs and Firebase Cloud Messaging once `APNS_*` or `FCM_SERVICE_ACCOUNT` is set; without them nothing changes. New endpoints `GET /api/v1/native_push/platforms` and `POST`/`DELETE /api/v1/native_push_devices`, `POST /api/v1/native_push_devices/test` (people only).
- The search box at the top also finds people and channels. Above the matching messages it lists the channels and DMs you can open (public channels and the private ones you are in) and the organization's people and bots. Picking a person opens your DM with them. `GET /api/v1/channels/search` takes `include_private=true` to add the private channels you are in. ([#429](https://github.com/grafficmedia/parletto-core/pull/429))
- Bots can rename, move, collapse and delete their own sidebar sections with `PATCH` and `DELETE /api/v1/sidebar_sections/:id`. ([#404](https://github.com/grafficmedia/parletto-core/pull/404))
- Bots can watch for notification keywords (`/api/v1/notification_keywords`). A message with one of the bot's keywords counts as a mention of the bot: it is in `GET /api/v1/mentions` and has `mentions_bot: true`. ([#403](https://github.com/grafficmedia/parletto-core/pull/403))
- Bots can check whether any of their threads have new replies with `GET /api/v1/threads/unread`. ([#402](https://github.com/grafficmedia/parletto-core/pull/402))
- Bots can mark all their channels, DMs and threads read with `POST /api/v1/organizations/:id/mark_all_read`. ([#399](https://github.com/grafficmedia/parletto-core/pull/399))
- Bots can post one of their scheduled messages right away with `POST /api/v1/scheduled_messages/:id/send_now`. ([#401](https://github.com/grafficmedia/parletto-core/pull/401))
- Bots can create sidebar sections and file a channel or DM under one (`POST /api/v1/sidebar_sections`, `PATCH /api/v1/channels/:id/sidebar_section`). ([#398](https://github.com/grafficmedia/parletto-core/pull/398))
- Bots can star and unstar a channel or DM with `PATCH /api/v1/channels/:id/star`. ([#396](https://github.com/grafficmedia/parletto-core/pull/396))
- Bots can mark a message unread with `POST /api/v1/channels/:channel_id/messages/:id/mark_unread`. ([#394](https://github.com/grafficmedia/parletto-core/pull/394))
- Bots can search the organization's public channels with `GET /api/v1/channels/search` to find one to join. ([#392](https://github.com/grafficmedia/parletto-core/pull/392))
- Bots can mute a channel or set its notification level (`toggle_mute`, `notification_level`), and their channel reads now include their own `membership`. ([#391](https://github.com/grafficmedia/parletto-core/pull/391))
- Bots can list every channel with unread messages, with the messages, using `GET /api/v1/unreads`. ([#388](https://github.com/grafficmedia/parletto-core/pull/388))
- Bots can join public channels with `POST /api/v1/channels/:id/join`. ([#386](https://github.com/grafficmedia/parletto-core/pull/386))
- Bots can mute and unmute a thread with `PATCH /api/v1/channels/:channel_id/messages/:id/thread/mute`. ([#385](https://github.com/grafficmedia/parletto-core/pull/385))
- Bots can set, list and cancel "remind me" reminders on messages. A due reminder arrives in the event feed as a `reminder` event (new `reminders_after` cursor). ([#384](https://github.com/grafficmedia/parletto-core/pull/384))
- Bots can create polls with `POST /api/v1/channels/:channel_id/polls`. ([#383](https://github.com/grafficmedia/parletto-core/pull/383))
- Bots can save and unsave messages and list their saved messages. ([#382](https://github.com/grafficmedia/parletto-core/pull/382))
- Bots can search messages across all the channels they are in with `GET /api/v1/messages/search`. ([#381](https://github.com/grafficmedia/parletto-core/pull/381))
- Bots can mark a thread read, which resets its `new_reply_count`. ([#379](https://github.com/grafficmedia/parletto-core/pull/379))
- Bots can list the organization's user groups with `GET /api/v1/user_groups`. ([#378](https://github.com/grafficmedia/parletto-core/pull/378))
- Bots can list the threads they take part in with `GET /api/v1/threads`. ([#377](https://github.com/grafficmedia/parletto-core/pull/377))
- Bots can schedule messages ("Send later") and list, edit and cancel their own scheduled messages. ([#376](https://github.com/grafficmedia/parletto-core/pull/376))
- Bots can read the People directory with `GET /api/v1/people`, without email addresses. ([#375](https://github.com/grafficmedia/parletto-core/pull/375))
- Bots can list the messages that @mention them with `GET /api/v1/mentions`.
- Bots can forward messages with `POST /api/v1/messages/:message_id/forward`. ([#372](https://github.com/grafficmedia/parletto-core/pull/372))
- Bots can list the organization's custom emoji with `GET /api/v1/custom_emojis` and react with them. ([#373](https://github.com/grafficmedia/parletto-core/pull/373))
- Bots can vote in polls. ([#371](https://github.com/grafficmedia/parletto-core/pull/371))
- Bots can set a channel's description with `PATCH /api/v1/channels/:id`. They can't change anything else about a channel. ([#369](https://github.com/grafficmedia/parletto-core/pull/369))
- Bots can read a message's edit history. ([#370](https://github.com/grafficmedia/parletto-core/pull/370))
- Bots can list, add, edit and remove channel bookmarks. ([#367](https://github.com/grafficmedia/parletto-core/pull/367))
- Bots can leave channels with `DELETE /api/v1/channels/:id/leave`. They can't leave DMs. ([#365](https://github.com/grafficmedia/parletto-core/pull/365))
- Bots can attach files to messages and replies (multipart `files[]`, up to 10 files of 5 MB each) and download attachments. Bot message reads now include `attachments`. ([#364](https://github.com/grafficmedia/parletto-core/pull/364))
- Bots can be members of user groups, so an @group mention reaches them too. ([#359](https://github.com/grafficmedia/parletto-core/pull/359))
- The People directory lists the organization's active bots with a BOT badge, and offers "Message" when you share a channel with one. ([#358](https://github.com/grafficmedia/parletto-core/pull/358))
- "Add people" and the new-channel picker list the organization's active bots, so you add a bot to a channel the same way you add a person. ([#355](https://github.com/grafficmedia/parletto-core/pull/355))
- Bots can pin and unpin messages and list a channel's pins. ([#354](https://github.com/grafficmedia/parletto-core/pull/354))
- The bot event feed can report deleted messages with a new `deletions_after` cursor. ([#353](https://github.com/grafficmedia/parletto-core/pull/353))
- The bot event feed can report reactions people add to or remove from the bot's messages with a new `reactions_after` cursor, so an owner can approve with ✅. This adds a database migration. ([#350](https://github.com/grafficmedia/parletto-core/pull/350))
- `GET /api/v1/bot` includes the bot's rate limits and how many requests it has left. ([#352](https://github.com/grafficmedia/parletto-core/pull/352))
- The bot event feed accepts `limit` (1 to 100, default 20). ([#351](https://github.com/grafficmedia/parletto-core/pull/351))
- Reading a thread accepts `after_id` and returns only the newer replies. ([#349](https://github.com/grafficmedia/parletto-core/pull/349))
- The bot event feed can report edited messages with a new `edits_after` cursor. Each event gains `event` and `edited_at`. ([#347](https://github.com/grafficmedia/parletto-core/pull/347))
- Search within one channel with `GET /api/v1/channels/:channel_id/messages/search?q=`, for members and bots. ([#348](https://github.com/grafficmedia/parletto-core/pull/348))
- Reactions take an optional `"action": "add"` or `"remove"`, so a retried request doesn't undo itself. Without it a reaction still toggles. ([#346](https://github.com/grafficmedia/parletto-core/pull/346))
- Every bot endpoint is now checked by a test for its documented error format and headers. ([#345](https://github.com/grafficmedia/parletto-core/pull/345))
- Bot message reads include `reply_count` (deleted replies not counted) and `last_reply_id`. ([#343](https://github.com/grafficmedia/parletto-core/pull/343))
- A "Handling 429s" recipe in the bot docs explains how to pace requests and retry safely. ([#342](https://github.com/grafficmedia/parletto-core/pull/342))
- Channel message reads accept `limit` (1 to 100, default 20). ([#337](https://github.com/grafficmedia/parletto-core/pull/337))
- @mentioning someone who isn't in the channel offers to add them, and sending the message adds them, if you may add members to that channel. ([#339](https://github.com/grafficmedia/parletto-core/pull/339))
- **Breaking for bot clients:** an unknown `/api/v1` path answers a JSON `404` instead of an HTML page. ([#335](https://github.com/grafficmedia/parletto-core/pull/335))
- Request ids for bot failure reports: the bot docs explain how to match a failed request's `X-Request-Id` to the server log. ([#334](https://github.com/grafficmedia/parletto-core/pull/334))
- Polling a channel with `after_id` is documented for its edge cases, and channel message reads are faster. ([#333](https://github.com/grafficmedia/parletto-core/pull/333))
- Bots can read one channel with `GET /api/v1/channels/:id`. ([#332](https://github.com/grafficmedia/parletto-core/pull/332))
- Bots can remove their own reactions. ([#330](https://github.com/grafficmedia/parletto-core/pull/330))
- Every API response to a bot carries `X-RateLimit-Limit`, `X-RateLimit-Remaining` and `X-RateLimit-Reset`. ([#329](https://github.com/grafficmedia/parletto-core/pull/329))
- Bots can send an `Idempotency-Key` on posts, replies and reactions, so a retry after a timeout never posts twice. ([#328](https://github.com/grafficmedia/parletto-core/pull/328))
- Bots can list a channel's members, without email addresses. ([#327](https://github.com/grafficmedia/parletto-core/pull/327))
- Bots can read one message and a whole thread. ([#326](https://github.com/grafficmedia/parletto-core/pull/326))
- Bots can edit and delete their own messages. ([#325](https://github.com/grafficmedia/parletto-core/pull/325))
- The audit log records channel renames and changes to who can post. ([#324](https://github.com/grafficmedia/parletto-core/pull/324))
- Bots can find out who they are with `GET /api/v1/bot`. ([#322](https://github.com/grafficmedia/parletto-core/pull/322))
- The audit log can be filtered by date range, in the page, the CSV download and the API. ([#321](https://github.com/grafficmedia/parletto-core/pull/321))
- The audit log records organization renames and icon changes. ([#323](https://github.com/grafficmedia/parletto-core/pull/323))
- The audit log records unarchived channels and rescinded invitations. ([#320](https://github.com/grafficmedia/parletto-core/pull/320))
- The audit log records people added to, removed from or leaving private channels. ([#318](https://github.com/grafficmedia/parletto-core/pull/318))
- The audit log records when an owner deletes someone else's message. The message's content is never stored. ([#319](https://github.com/grafficmedia/parletto-core/pull/319))
- The audit log records invite links created and revoked. ([#317](https://github.com/grafficmedia/parletto-core/pull/317))
- The audit log keeps the name of someone who deleted their account, instead of showing "Deleted user". ([#316](https://github.com/grafficmedia/parletto-core/pull/316))
- `parletto:doctor` checks that the server can reach the browsers' push services. Set `PARLETTO_DOCTOR_OFFLINE=1` to skip the check. ([#315](https://github.com/grafficmedia/parletto-core/pull/315))
- "Send a test notification" in Settings → Notifications sends a push to the current device. ([#314](https://github.com/grafficmedia/parletto-core/pull/314))
- The audit log records each audit log CSV download. ([#313](https://github.com/grafficmedia/parletto-core/pull/313))
- The audit log records incoming webhooks created and deleted, organization exports and imports. ([#309](https://github.com/grafficmedia/parletto-core/pull/309))
- Web Push notifications: a device that turned on "Notify me on this device when Parletto is closed" is notified of DMs, mentions and keywords while no Parletto tab is open. ([#305](https://github.com/grafficmedia/parletto-core/pull/305))
- The audit log can be filtered by kind and by member. ([#304](https://github.com/grafficmedia/parletto-core/pull/304))
- Owners can download the audit log as CSV. ([#308](https://github.com/grafficmedia/parletto-core/pull/308))
- Bots can be @mentioned and sent DMs. Revoking a bot makes its DMs read-only. ([#303](https://github.com/grafficmedia/parletto-core/pull/303))
- Bots can follow every channel they are in through one event feed, `GET /api/v1/bot/events`. ([#302](https://github.com/grafficmedia/parletto-core/pull/302))
- Owners can see which members have two-factor sign-in on, and filter the members list to those who don't. ([#300](https://github.com/grafficmedia/parletto-core/pull/300))
- The audit log records two-factor sign-in being turned on or off, and password changes. ([#295](https://github.com/grafficmedia/parletto-core/pull/295))
- "When Parletto is closed" in Settings → Notifications subscribes a browser to push notifications. It needs HTTPS. This adds a database migration. ([#294](https://github.com/grafficmedia/parletto-core/pull/294))
- Owners can require two-factor sign-in for every member of an organization. This adds a database migration. ([#293](https://github.com/grafficmedia/parletto-core/pull/293))
- `bin/rails parletto:doctor` checks an install (secrets, mail host, SMTP, HTTPS, storage, migrations, database integrity, background jobs) and says how to fix each problem. ([#292](https://github.com/grafficmedia/parletto-core/pull/292))
- `bin/backup` and `bin/restore` back up and restore a Docker Compose install, including uploads. ([#291](https://github.com/grafficmedia/parletto-core/pull/291))
- `bin/backup --archive` writes the backup as one `backups/<YYYYMMDD-HHMMSS>.tar.gz` file, and `bin/restore` restores either form. `--keep N` counts archives and directories together. The backup, wipe, restore, upgrade from v0.1.2 and rollback steps in the README were run end to end with Docker Compose.
- Owners can set a welcome message that new members see once on their dashboard. This adds a database migration. ([#289](https://github.com/grafficmedia/parletto-core/pull/289))
- `bin/rails "parletto:two_factor:reset[EMAIL]"` lets the server operator turn off two-factor sign-in for someone who lost their codes. ([#286](https://github.com/grafficmedia/parletto-core/pull/286))
- "Where you're signed in" in Settings → About Me lists your sessions and lets you sign out any of them. ([#284](https://github.com/grafficmedia/parletto-core/pull/284))
- Outgoing webhooks send new messages from chosen public channels to your server, Slack-style. This adds a database migration. ([#285](https://github.com/grafficmedia/parletto-core/pull/285))
- Owners get an Insights page with active members, message counts and the busiest channels over 7 and 30 days. ([#283](https://github.com/grafficmedia/parletto-core/pull/283))
- Two-factor sign-in with an authenticator app and one-time recovery codes. This adds a database migration and the `rotp` and `rqrcode` gems. ([#282](https://github.com/grafficmedia/parletto-core/pull/282))
- "Download my data" in Settings → About Me downloads your profile and your own messages as JSON. ([#281](https://github.com/grafficmedia/parletto-core/pull/281))
- Bot tokens: owners create bots in Settings → Integrations, add them to channels, and the bots use the API with `Authorization: Bearer <token>`. This adds a database migration. ([#273](https://github.com/grafficmedia/parletto-core/pull/273))
- `GET /api/v1/channels/:id/messages?after_id=` returns the messages after a given id, for polling. ([#280](https://github.com/grafficmedia/parletto-core/pull/280))
- Guest members, who see only the channels they were added to and the people in them. ([#270](https://github.com/grafficmedia/parletto-core/pull/270))
- Members can read a public channel before joining it. ([#271](https://github.com/grafficmedia/parletto-core/pull/271))
- Owners can invite someone as a guest to specific channels. This adds a database migration. ([#274](https://github.com/grafficmedia/parletto-core/pull/274))
- A People directory lists everyone in the organization, with search. ([#264](https://github.com/grafficmedia/parletto-core/pull/264))
- Notification keywords: words that notify you like an @mention. This adds a database migration. ([#263](https://github.com/grafficmedia/parletto-core/pull/263))
- Owners can set how long messages are kept (30, 90 or 365 days, or forever). This adds a database migration. ([#261](https://github.com/grafficmedia/parletto-core/pull/261))
- Announcement channels where only organization owners can post. This adds a database migration. ([#262](https://github.com/grafficmedia/parletto-core/pull/262))
- Owners can choose default channels that new members join. This adds a database migration. ([#260](https://github.com/grafficmedia/parletto-core/pull/260))
- Channel bookmarks: a bar of links under the channel header. This adds a database migration. ([#259](https://github.com/grafficmedia/parletto-core/pull/259))
- A "Get started" checklist on new owners' dashboards. This adds a database migration. ([#258](https://github.com/grafficmedia/parletto-core/pull/258))
- Title and pronouns on your profile. This adds a database migration. ([#257](https://github.com/grafficmedia/parletto-core/pull/257))
- Custom emoji are included in the organization export and import. ([#251](https://github.com/grafficmedia/parletto-core/pull/251))
- Custom sidebar sections to group your channels and DMs. This adds a database migration. ([#249](https://github.com/grafficmedia/parletto-core/pull/249))
- An organization audit log for owners. This adds a database migration. ([#248](https://github.com/grafficmedia/parletto-core/pull/248))
- Your local time in the user popover, and a time zone setting. This adds a database migration. ([#247](https://github.com/grafficmedia/parletto-core/pull/247))
- Custom emoji, added by owners and usable in messages and reactions. This adds a database migration. ([#246](https://github.com/grafficmedia/parletto-core/pull/246))
- Incoming webhooks accept Slack's payload formats, so tools that post to Slack work unchanged. ([#244](https://github.com/grafficmedia/parletto-core/pull/244))
- A dark theme, with Light, Dark and Match system in Settings → Appearance. This adds a database migration. ([#243](https://github.com/grafficmedia/parletto-core/pull/243))
- A Threads page listing the threads you started or replied to. ([#242](https://github.com/grafficmedia/parletto-core/pull/242))
- An All unreads page listing every channel and DM with unread messages. ([#241](https://github.com/grafficmedia/parletto-core/pull/241))
- "Also send to #channel" for thread replies. This adds a database migration. ([#240](https://github.com/grafficmedia/parletto-core/pull/240))
- Incoming webhooks: owners create a secret URL that posts into a channel. This adds database migrations. ([#238](https://github.com/grafficmedia/parletto-core/pull/238))
- Shareable invite links with an expiry and a maximum number of uses. This adds a database migration. ([#237](https://github.com/grafficmedia/parletto-core/pull/237))
- A Drafts page and a "Draft" marker in the sidebar for unsent messages. ([#236](https://github.com/grafficmedia/parletto-core/pull/236))
- Per-channel notification level: All messages, Only mentions or Muted. This adds a database migration. ([#235](https://github.com/grafficmedia/parletto-core/pull/235))
- A keyboard shortcuts dialog, opened with "?" or Ctrl/⌘+/. ([#234](https://github.com/grafficmedia/parletto-core/pull/234))
- User groups that can be @mentioned with a handle, such as @designers. This adds database migrations. ([#233](https://github.com/grafficmedia/parletto-core/pull/233))
- Slash commands in the composer: `/shrug`, `/me`, `/topic`, `/status`, `/away` and `/active`. ([#232](https://github.com/grafficmedia/parletto-core/pull/232))
- Forward a message to another channel or DM. This adds a database migration. ([#231](https://github.com/grafficmedia/parletto-core/pull/231))
- Starred channels and DMs. This adds a database migration. ([#230](https://github.com/grafficmedia/parletto-core/pull/230))
- "Mark unread" on a message. ([#229](https://github.com/grafficmedia/parletto-core/pull/229))
- Pause notifications for a while from Settings → Notifications. This adds a database migration. ([#228](https://github.com/grafficmedia/parletto-core/pull/228))
- "Send later" schedules a message from the composer. This adds a database migration. ([#226](https://github.com/grafficmedia/parletto-core/pull/226))
- "Remind me" on a message. This adds a database migration. ([#225](https://github.com/grafficmedia/parletto-core/pull/225))
- `@channel` and `@here` mentions. ([#224](https://github.com/grafficmedia/parletto-core/pull/224))
- "Mark as read" for one channel or DM from its sidebar menu. ([#222](https://github.com/grafficmedia/parletto-core/pull/222))
- Custom status with an emoji, text and an expiry. This adds a database migration. ([#221](https://github.com/grafficmedia/parletto-core/pull/221))
- More message search filters: `after:`, `before:`, `has:link` and `in:@person`. The migration backfills a new column. ([#216](https://github.com/grafficmedia/parletto-core/pull/216))
- User Settings shows the Parletto version. ([#217](https://github.com/grafficmedia/parletto-core/pull/217))
- "Mark all as read" for the whole organization, also with Shift+Esc. ([#215](https://github.com/grafficmedia/parletto-core/pull/215))
- `bin/rails "parletto:import:parletto[ORG_SLUG,FILE]"` imports a Parletto organization export into another server. ([#214](https://github.com/grafficmedia/parletto-core/pull/214))
- Presence: a green dot on members who are online, which each person can hide. This adds a database migration. ([#213](https://github.com/grafficmedia/parletto-core/pull/213))
- `bin/rails "parletto:import:slack[ORG_SLUG,DIR]"` imports a Slack workspace export. See `docs/slack-import.md`. This adds a database migration. ([#212](https://github.com/grafficmedia/parletto-core/pull/212)) It handles more of Slack's export format:
  - `DRY_RUN=1` prints the summary without saving anything.
  - Deleted users and users without an email keep their name on an archived account, and bots post under their own name.
  - A reply whose thread start is missing becomes a channel message with a note.
  - Files become a line with their name or link.
  - Quotes, lists and channel references are converted, and edits are marked.
  - The summary has a line for everything skipped, and reruns say "reused".
  - 10,000 messages import in well under a minute on SQLite.
- Arrow Up in an empty composer edits your last message. ([#211](https://github.com/grafficmedia/parletto-core/pull/211))
- Saved messages. This adds a database migration. ([#209](https://github.com/grafficmedia/parletto-core/pull/209))
- A "New messages" divider when you open a channel with unread messages. ([#207](https://github.com/grafficmedia/parletto-core/pull/207))
- Channel topics, shown in the channel header and in channel search. This adds a database migration. ([#208](https://github.com/grafficmedia/parletto-core/pull/208))
- Message search filters `in:` and `from:`. ([#206](https://github.com/grafficmedia/parletto-core/pull/206))
- Owners can download an organization export as JSON. ([#204](https://github.com/grafficmedia/parletto-core/pull/204))
- Ctrl+K or ⌘K opens a quick switcher for channels and DMs. ([#200](https://github.com/grafficmedia/parletto-core/pull/200))
- Delete your account from Settings → About Me. Your messages stay, shown as from "Deleted user". This adds a database migration. ([#180](https://github.com/grafficmedia/parletto-core/pull/180))
- When email isn't configured, pending invitations have a "Copy link" button for their sign-up link. ([#170](https://github.com/grafficmedia/parletto-core/pull/170))
- `PARLETTO_SIGNUP=invite_only` closes sign-up to everyone without an invitation. ([#168](https://github.com/grafficmedia/parletto-core/pull/168))
- Typing indicators in channels, DMs and threads. ([#94](https://github.com/grafficmedia/parletto-core/pull/94))
- The browser tab shows your unread count in its title and favicon. ([#95](https://github.com/grafficmedia/parletto-core/pull/95))
- An organization dashboard with unread channels, recent mentions and your threads. ([#97](https://github.com/grafficmedia/parletto-core/pull/97))
- On a new server `/login` sends the first visitor to sign-up, and an owner who is alone in an organization is prompted to invite their team. ([#104](https://github.com/grafficmedia/parletto-core/pull/104))
- Polls. ([#107](https://github.com/grafficmedia/parletto-core/pull/107))
- Polls can close automatically after a set time and post their results. This adds a database migration. ([#147](https://github.com/grafficmedia/parletto-core/pull/147))
- Message search. The migration backfills a new column, so the first boot on a large install may take a moment. ([#148](https://github.com/grafficmedia/parletto-core/pull/148))
- Message links that open a message, or a reply in its thread, and highlight it. ([#152](https://github.com/grafficmedia/parletto-core/pull/152))
- Pinned messages for each channel. This adds a database migration. ([#154](https://github.com/grafficmedia/parletto-core/pull/154))
- The Mentions page loads older mentions past the newest 50. ([#151](https://github.com/grafficmedia/parletto-core/pull/151))
- Message search loads older results past the newest 50. ([#163](https://github.com/grafficmedia/parletto-core/pull/163))
- Link previews for the first link in a message, which you can turn off in Settings → About Me. ([#108](https://github.com/grafficmedia/parletto-core/pull/108))
- SMTP can be configured with `SMTP_*` environment variables instead of encrypted credentials. ([#100](https://github.com/grafficmedia/parletto-core/pull/100))
- `bin/rails parletto:reset_password EMAIL=...` lets the server operator reset a password without email. ([#113](https://github.com/grafficmedia/parletto-core/pull/113))
- Bot API documentation in `docs/bots-api.md`. ([#276](https://github.com/grafficmedia/parletto-core/pull/276))
- Step-by-step Docker Compose upgrade instructions in the README. ([#123](https://github.com/grafficmedia/parletto-core/pull/123))
- Change your password in Settings → About Me. ([#178](https://github.com/grafficmedia/parletto-core/pull/178))
- Leave an organization yourself from Organization Settings → Membership. ([#181](https://github.com/grafficmedia/parletto-core/pull/181))
- Thread replies send a Web Push to the people who wrote in the thread. ([#311](https://github.com/grafficmedia/parletto-core/pull/311))
- A "Following your channels" recipe in the bot docs explains every event feed cursor, and the example bot loop keeps them in a state file. ([#360](https://github.com/grafficmedia/parletto-core/pull/360))
- A "Breaking changes and upgrade notes" section in the bot docs lists every change since v0.1.2 that a bot client must adapt to. ([#344](https://github.com/grafficmedia/parletto-core/pull/344))
- A runnable example bot, `docs/examples/bot-loop.sh`, linked from a quick start in the bot docs. ([#341](https://github.com/grafficmedia/parletto-core/pull/341))
- A backup restored under a different `SECRET_KEY_BASE` is no longer reported as a success. `parletto:doctor` and Settings → Server health have a new Secret key check: it decrypts one two-factor secret and verifies the signed link of one file in a message, and FAILs with "this database was written under a different SECRET_KEY_BASE; put the old one back in .env before anyone signs in or edits". It is OK, with a note, when nothing is encrypted or signed yet. The new `bin/rails parletto:key_check` runs only this check and exits 1 when it fails. `bin/restore` runs it once the databases are in place: on a mismatch it says "Restored <backup>, but ...", leaves the app stopped (with `--no-start` too) and exits 1. No migration.
- A planned change of `SECRET_KEY_BASE` no longer signs everyone out or breaks two-factor sign-in. Put the old value in the new `SECRET_KEY_BASE_PREVIOUS` variable: sessions, the signed links of files in messages (so an edit keeps its files), other signed ids, two-factor secrets and outgoing webhook tokens made under it keep working, and everything new uses the new key only. The Web Push key still follows `SECRET_KEY_BASE`. While something reads only under the old key, the doctor's Secret key check (and `parletto:key_check`, which then exits 0, so `bin/restore` passes) is a WARN instead of a FAIL, and the Credentials line says the variable is set. `AttachmentEmbedBackfill` becomes optional cleanup; once it and a re-encryption of the secrets have run, the check says the variable can be removed. See [Change SECRET_KEY_BASE](DEPLOYMENT.md#change-secret_key_base). No migration.
- "Send feedback", as in Slack: Settings (the account menu, next to Keyboard shortcuts and Logout) has a "Send feedback" entry, on desktop and phones. It opens one box, "Tell us what broke or what you wish Parletto did. We attach the page you are on and your app version.", with Cancel and Send, and a "Thanks, your feedback is in." toast. The text (2 to 4000 characters) is kept with the page, the version and commit Settings shows, the browser's user agent, the person, the organization they had open and the time. 5 an hour per person, then a 429. Server admins (see Server health below) read it in a new Feedback section under the checks on Settings → Server health, newest first, 50 at a time, and a host operator lists it in a shell with `bin/rails "parletto:feedback:list[7d]"` (or `[2026-11-01]`). Nothing else happens to it: no email, no statuses. New routes: `POST /api/v1/feedback` and `GET /api/v1/feedback` (server admins only, 404 otherwise; `page`, `per_page`). A migration adds the `feedback_items` table.
- Settings → Server health shows `parletto:doctor`'s checks in the app, so a self-hoster sees broken mail, push, storage, backups or an old version without a shell, much like Slack's Admin → Settings. Each check is a row with a green, amber or red dot, its name and its message, plus a "How to fix" link to the docs section for a warning or failure. The header shows the version and commit and when the checks ran, and a "Run checks again" button runs them again. The latest release from GitHub is kept for an hour, and "Run checks again" asks again. Only the owner of the server's only organization sees it, or anyone whose email is in the new `PARLETTO_SERVER_ADMINS` variable (comma-separated). On a server with several organizations, owners see nothing: no sidebar entry, and a 404 from the page and from the new route `GET /api/v1/server_health`. Organizations JSON has `server_admin`. A new "Last backup" check, on Docker Compose installs, warns when `bin/backup` hasn't run for 2 days or has never run; `bin/backup` now records its time in the storage volume (`/rails/storage/.last-backup`, left out of the backup).
- Notification schedule, as in Slack: Settings → Notifications → "Notification schedule" allows notifications Every day, on Weekdays or on Custom days, from one time to another in the member's time zone. A window like 22:00–08:00 runs overnight and belongs to the day it starts on. Outside the window, no Web Push, no app notification and no away email goes out; unread and mention counts, the bell and in-app sounds behave as before. The rail and Settings show "Notifications paused until 08:00, by your notification schedule", the same state as a manual pause, and other open tabs pick a change up at once. Until a time zone is set in About Me the form asks for one. The default is every day, all day, so nothing changes for existing members. `GET`/`PATCH /api/v1/users/current` have `notification_schedule_days` (Monday bit 0 to Sunday bit 6), `notification_schedule_start_minute` and `notification_schedule_end_minute` (minutes after local midnight); `notifications_paused_until` is now the later of the manual pause and the next window start, with `notifications_paused_by_schedule` and `notification_schedule_closes_at`. The organization export and the personal data export carry the schedule, and an import gives accounts it creates the exported time zone and schedule.
- Channel Members dialog: "Find members" at the top filters the list as you type, by name or email, as in Slack. The count reads "3 of 42 members" while filtering, and an empty result says "No one matches" with the query. The field takes focus on desktop, not on phones.
- "Remove from channel", as in Slack: in a channel's Members list, organization owners and the channel's creator can take someone else out of a public or private channel, after a "Remove Bo from #design?" confirmation. The people still in it see "Ada removed Bo from #design" (new `kind` `system_remove`, under the same Settings → Details toggle, which now reads "Post a message when members join, leave or are removed, or a channel is renamed, described or archived"). The channel leaves the removed person's sidebar, and closes if they have it open. Not in General, DMs or archived channels. New route: `DELETE /api/v1/channels/:id/members/:user_id`.
- Bots can long-poll the event feed: `GET /api/v1/bot/events?after_id=…&wait=25` holds the request until something new arrives, up to 25 seconds, and answers within about half a second of it. Without `wait` nothing changes. Empty polls no longer write to the server log at `info` level, and a poll with events writes one line, so a bot polling every few seconds no longer fills the log. `docs/examples/bot-loop.sh` uses `wait=25` instead of sleeping 5 seconds. See [Long polling](docs/bots-api.md#long-polling).
- More channel events get a muted line, on the same rules as "Bo joined #General": "Ada left #general", "Ada renamed the channel from #old to #new", "Ada set the channel description: …" (the first 200 characters, as plain text) or "Ada removed the channel description", and "Ada archived this channel" / "Ada unarchived this channel". DMs, bots and removing someone from the organization post none. The Settings → Details toggle covers them all and now reads "Post a message when members join or leave, or a channel is renamed, described or archived". New `kind` values: `system_leave`, `system_rename`, `system_description`, `system_archive`, `system_unarchive`.
- "Bo joined #General": when someone joins the organization, joins a channel or is added to one, a muted line says so in each channel they entered, live, as in Slack. It counts as no unread or mention and sends no notification, push or email. Search leaves it out, and it can't be replied to, reacted to, pinned, saved or forwarded. Owners turn it off in Settings → Details ("Post a message when someone joins a channel"). Messages JSON has a `kind` field (`"message"` or `"system_join"`), also in the JSON export. The Members page moves an accepted invitation out of Pending without a reload.
- Self-hosts can keep the main database in PostgreSQL 16, the database Parletto Pro runs on. Add `COMPOSE_FILE=docker-compose.yml:docker-compose.postgres.yml` and a `POSTGRES_PASSWORD` to `.env` before the first start, and a `postgres:16` `db` service holds people, channels and messages, while the cache, job queue and WebSocket databases stay in SQLite on the volume. `bin/backup` adds a `pg_dump` of it (`production.pgdump`) to each backup, and `bin/restore` loads it back. It refuses a SQLite backup on a PostgreSQL install and the other way round. A `DATABASE_URL` points at a PostgreSQL server you already run. The image now includes the `pg` gem. See [Use PostgreSQL](README.md#use-postgresql).
- An install that started on SQLite can move to PostgreSQL with its data: `bin/rails parletto:db:move_to_postgres` copies the main SQLite database into an empty PostgreSQL one made by `db:prepare`, in one transaction. Ids, timestamps and id sequences carry over, and it checks the row count of every table. The SQLite file is left unchanged, so taking the two lines back out of `.env` returns to it. See [Move from SQLite to PostgreSQL](README.md#move-from-sqlite-to-postgresql). `bin/upgrade-test` rehearses it as `sqlite-to-pg`.
- `parletto:doctor` says where it tried to connect when the database is unreachable ("Could not connect to PostgreSQL at db:5432", with `docker compose ps db`, `logs db` and `up -d`), instead of "The check itself failed" with Rails' multi-line error.
- Bots can page through a big channel's members, as with Slack's `conversations.members`: `GET /api/v1/channels/:id/members?limit=200` answers `{ "members": [...], "next_cursor": "..." }`, and `?cursor=` gets the next page. Without `limit` the answer is the whole list, as before. See [List a channel's members](docs/bots-api.md#list-a-channels-members).

### Changed

- Repository and image moved to Graffic-Applications: the repository is https://github.com/Graffic-Applications/parletto-core and the image is `ghcr.io/graffic-applications/parletto-core`. Old `ghcr.io/grafficmedia/parletto-core` images stay for v0.1.1/v0.1.2. (PCORE-558)
- Following a thread means getting its reply notifications, as in Slack. A member mentioned in a thread (an @name, @channel or @here, a user group or a keyword, in its first message or a reply still there) now gets the in-app notification and the Web Push for the replies after the mention, like the people who wrote in it, unless they muted the thread. Before, only the thread's writers did, and a mention reached the member for that one message.
- The sidebar tells mentions from plain unreads, as in Slack. A channel with unread messages shows its name in bold, and its number now counts only the unread messages that mention you (an @mention, @channel/@here, a group or one of your keywords), including thread replies that mention you; opening the channel clears both. DMs keep their unread count. "Your Mentions" shows the organization's unread mention count, and the organization rail shows its mentions and DM unreads as a number, with a dot for any other unread. The `unread_counts` message on the notifications cable gains `mention_counts` (channel id to unread mentions, DMs left out) and `organization_mention_counts` (organization id to unread mentions plus DM unreads); `counts` and `organization_counts` are unchanged.
- Unread thread replies work as in Slack. A reply only in a thread no longer marks its channel unread; one that @mentions you still does, and a reply also sent to the channel counts there as before. In the channel the thread's first message shows "N replies", with "M new" in bold and when the last reply came, until you open the thread; reading the channel leaves it. The sidebar's Threads item goes bold while any of your threads has new replies, with a count of the new replies that mention you. The Threads page lists threads with new replies first, marked "New", and opens each at its first new reply. `GET /api/v1/threads/unread` gains `unread_mentions`, `GET /api/v1/threads` gains `first_new_reply_id`, and channel message reads gain `thread_unread_count` and `last_reply_at` on thread roots (people only).
- A thread opens with a "New replies" line before the first reply you had not seen, as a channel has "New messages". "M new" on a thread's first message is now only for threads you follow, the ones on your Threads page (you started it or replied in it), so it agrees with the Threads page and the sidebar's Threads item; other threads in the channel just show their reply count. `GET /api/v1/channels/:channel_id/messages/:id/thread` gains `first_new_reply_id`.
- **Breaking for bot clients:** a bot's channel `unread_count` and `GET /api/v1/unreads` no longer include thread-only replies in threads the bot wrote in, only those that @mention it, and `GET /api/v1/threads` lists threads with new replies first. See [Breaking changes and upgrade notes](docs/bots-api.md#breaking-changes-and-upgrade-notes).
- The sidebar's Threads item now shows how many followed threads have new replies, instead of a dot. ([#496](https://github.com/grafficmedia/parletto-core/pull/496))
- Message search is served from a trigram index (FTS5 on SQLite, `pg_trgm` on PostgreSQL), so searching a large organization stays fast. The index is built by a migration on the first boot. ([#449](https://github.com/grafficmedia/parletto-core/pull/449), [#455](https://github.com/grafficmedia/parletto-core/pull/455))
- Large organizations load faster: the dashboard, Threads, Unreads and forward pages, the sidebar and API requests do much less work per request, and sending in a big public channel no longer costs a query per member (above 100 recipients the fan-out runs as a background job). ([#448](https://github.com/grafficmedia/parletto-core/pull/448), [#456](https://github.com/grafficmedia/parletto-core/pull/456), [#457](https://github.com/grafficmedia/parletto-core/pull/457), [#460](https://github.com/grafficmedia/parletto-core/pull/460), [#461](https://github.com/grafficmedia/parletto-core/pull/461), [#462](https://github.com/grafficmedia/parletto-core/pull/462), [#463](https://github.com/grafficmedia/parletto-core/pull/463), [#508](https://github.com/grafficmedia/parletto-core/pull/508))
- The Docker image is about 560 MB instead of 860 MB: it no longer contains `node_modules`, the test gems or a build-time dummy secret. ([#437](https://github.com/grafficmedia/parletto-core/pull/437), [#501](https://github.com/grafficmedia/parletto-core/pull/501))
- On desktop, opening a channel or DM puts the cursor in its composer. Phones don't, so the keyboard doesn't cover the messages. ([#422](https://github.com/grafficmedia/parletto-core/pull/422), [#431](https://github.com/grafficmedia/parletto-core/pull/431))
- The channel browser's search box says "Search or type a new channel name…" and shows "Type a name to create a channel". ([#476](https://github.com/grafficmedia/parletto-core/pull/476))
- The attach button sits directly after the link button in every composer (channels, DMs, thread replies and message edits), on desktop and on phones. It used to be first in a channel composer on a phone and last everywhere else.
- A server running `main` after a release shows its version as, for example, `0.1.2+unreleased` in Settings and in `parletto:doctor`, so you can tell an upgrade to `main` from the release. ([#447](https://github.com/grafficmedia/parletto-core/pull/447))
- The bot docs now start from the rule a bot follows (in a channel it can do what a member can) and include a table mapping each member action to its bot endpoint. ([#406](https://github.com/grafficmedia/parletto-core/pull/406))
- **Breaking for bot clients:** an unknown `/api/v1` path is a JSON `404`, an edit without content and blank-looking content are a `422`, and `reply_count` in bot reads no longer counts deleted replies. See [Breaking changes and upgrade notes](docs/bots-api.md#breaking-changes-and-upgrade-notes). ([#344](https://github.com/grafficmedia/parletto-core/pull/344))
- An @mention adds someone to a channel only if the sender may add members there, the same rule as "Add people". ([#339](https://github.com/grafficmedia/parletto-core/pull/339))
- **Breaking for bot clients:** every error a bot gets from `/api/v1` now has the body `{"success":false,"errors":["..."]}`. The old `{"error":"..."}` form is gone. ([#331](https://github.com/grafficmedia/parletto-core/pull/331))
- Messages can hold up to 4,000 characters (was 1,000), for people, bots and incoming webhooks. ([#301](https://github.com/grafficmedia/parletto-core/pull/301))
- A browser signed out from another device now goes to the sign-in page with a notice, instead of failing on every action. ([#299](https://github.com/grafficmedia/parletto-core/pull/299))
- New passwords need at least 8 characters, and can't be a common password or your email address. Existing passwords keep working. The development seed accounts now use `parletto-demo-42`. ([#288](https://github.com/grafficmedia/parletto-core/pull/288))
- The quick switcher shows its keyboard shortcut (⌘K or Ctrl K). ([#210](https://github.com/grafficmedia/parletto-core/pull/210))
- `docker-compose.yml` reads the image name from `PARLETTO_IMAGE`, so a second install on the same host can use its own image tag. ([#201](https://github.com/grafficmedia/parletto-core/pull/201))
- CI runs on `ubuntu-24.04`. ([#202](https://github.com/grafficmedia/parletto-core/pull/202))
- The README's Docker Compose quick start uses the files from the v0.1.2 tag, and the docs mark the settings v0.1.2 doesn't have yet. ([#177](https://github.com/grafficmedia/parletto-core/pull/177))
- The README quick starts were rechecked from a fresh clone: libvips is listed as a prerequisite, and `PARLETTO_PORT` is documented. ([#162](https://github.com/grafficmedia/parletto-core/pull/162))
- The background job runner is documented as required. Set `SOLID_QUEUE_IN_PUMA=true` (Docker Compose already does) or run `bin/jobs`. ([#150](https://github.com/grafficmedia/parletto-core/pull/150))
- Without SMTP configured, production sends no email and logs a warning at boot instead of trying SendGrid. Invitations still show a sign-up link to share. ([#100](https://github.com/grafficmedia/parletto-core/pull/100))
- Redesigned login, sign-up and password screens. ([#99](https://github.com/grafficmedia/parletto-core/pull/99))
- The sign-up page opened from an invitation fills in the invited email and names the organization. ([#176](https://github.com/grafficmedia/parletto-core/pull/176))
- Dependency updates: `@tanstack/react-query`, `lucide-react`, `react-router-dom`, `sqlite3`, `aws-sdk-s3`, `aws-sdk-core`, `tailwindcss-rails` and `selenium-webdriver`. No behavior change. ([#405](https://github.com/grafficmedia/parletto-core/pull/405))
- Dependency updates: `@rails/actioncable`, `@tanstack/react-query`, `lucide-react`, `@vitejs/plugin-react`, `vite`, `solid_queue` (1.7.2, no migration), `aws-sdk-s3` and `aws-sdk-core`. No behavior change. ([#415](https://github.com/grafficmedia/parletto-core/pull/415))
- Dependency updates: `aws-sdk-s3`, `@tanstack/react-query`, `@babel/core` and `typescript-eslint`. No behavior change. ([#267](https://github.com/grafficmedia/parletto-core/pull/267))
- Dependency updates: `bootsnap` and `@tanstack/react-query`. No behavior change. ([#277](https://github.com/grafficmedia/parletto-core/pull/277))
- The minimum server in DEPLOYMENT.md is now 2 GB RAM, up from 1 GB. With 700 MB for the container, 20 people posting and uploading got it killed for running out of memory twice in three minutes. Troubleshooting has new entries for a full disk, a container that restarts with no error in its log, and PostgreSQL going down.
- DEPLOYMENT.md's Backups section gives the space a backup and a restore need, measured on 100k messages and 3 GB of uploads: about twice the uploads free on the host with `--archive`, and the whole backup free in the volume to restore. The README says what to do when a restore's key check fails after a deliberate key change (`AttachmentEmbedBackfill.run`, two-factor set up again) or on a backup from an older release (start the app to migrate, then `parletto:key_check`). Troubleshooting covers a restore that stops with `no space left on device`.
- DEPLOYMENT.md's Backups section gives PostgreSQL numbers, measured on 100k messages and 1 GB of uploads under load: a 1 s `pg_dump` of 6.7 MB for a 92 MB database, about twice the database free in the `parletto_postgres` volume to restore, and a backup restores into the same PostgreSQL major version or a newer one. It also says that a message deleted while `bin/backup` runs can come back without its file. Troubleshooting covers a restore that stops in `pg_restore`, from a full PostgreSQL volume or an older PostgreSQL.
- DEPLOYMENT.md's Server requirements give the result of a 7-hour soak on 2 GB: 20 people posting about once a second level off at about 650 MB of memory, and only uploads and messages grow the disk. Troubleshooting covers pages and posting that slow down as the history grows on SQLite (run `ANALYZE` once), a disk that fills faster than uploads explain (the cable database and the container log on older releases, and how to shrink them), and `"status":502` log lines for requests Rails answered. The README's `docker run` command caps the log with `--log-opt`, as `docker-compose.yml` does.
- `parletto:import:slack` takes the zip Slack downloads as well as the unzipped folder, and a broken export no longer leaves a half-imported organization. A zip that is not a Slack export (damaged, a Discord or Mattermost export, files that would land outside the folder, more than 2 GB unzipped) or a missing or empty `users.json` or `channels.json` stops it with a plain message before anything is written. A day file that is not valid JSON is skipped and named in the summary instead of stopping its channel. The import saves as it goes, whole messages a fraction of a second at a time, so people can keep chatting during a large import. With SQLite, a 50,000-message import used to fail every message sent while it ran; now sends during it took 0.1 s at the median and 0.6 s at worst. Its memory stays at about 250 MB, where it grew to 1.9 GB. If it stops on an unexpected error midway, it says so and prints what it saved, and running it again adds the rest. See [Large exports](docs/slack-import.md#large-exports) and [If the import stops midway](docs/slack-import.md#if-the-import-stops-midway). Imported channels remember their Slack id, so running the import again after renaming one creates no duplicate; the summary says how much was already imported. See [Problems with the export](docs/slack-import.md#problems-with-the-export).
- Replying in a thread, replying with "Also send to channel", editing and deleting in a big public channel no longer cost a query per member. At 1,000 people a reply also sent to the channel took 1.8 s on SQLite and now takes about 25 ms, and a deletion went from 1.1 s to 16 ms. Above 100 recipients, telling everyone else runs as a background job, as sending does. See [docs/sizing.md](docs/sizing.md#replying-editing-and-deleting). ([#511](https://github.com/grafficmedia/parletto-core/pull/511))
- Reacting, pinning and changing bookmarks in a public channel with more than 100 people no longer tell everyone inside the request. The job that does it runs after the channel's earlier message updates. At 1,000 people a reaction took 31 ms on SQLite and 270 ms on PostgreSQL, and now takes 12 and 33 ms. See [docs/sizing.md](docs/sizing.md#reactions-pins-and-bookmarks).
- Faster in large organizations. At 1,000 people the Unreads page went from 211 ms to 13 ms, and the sidebar's channel list, opening a channel, channel members, the DM picker and Settings → Members to between 4 and 16 ms on SQLite, between a half and an eighth of what they took before. A channel's page no longer loads every member to show it.

### Removed

- The unused `/api/v1/organizations/:organization_id/files` endpoints, whose uploads could never be downloaded or deleted again. The composer's file endpoints are unchanged. ([#119](https://github.com/grafficmedia/parletto-core/pull/119))
- The `sgid=` parameter of `GET /organizations/:organization_id/files/download`, which never worked. Use `key=`. ([#119](https://github.com/grafficmedia/parletto-core/pull/119))
- The repository no longer ships encrypted credentials. Development and tests run without them, and your own credentials file stays out of git. ([#417](https://github.com/grafficmedia/parletto-core/pull/417))

### Security

- With an assets CDN, logging out or deleting the account now removes the `parletto_assets` cookie, and a copy kept from that session can no longer read organization files. Before, it worked until it expired 24 hours later. No configuration change is needed.
- Rails 8.1.4.1 and addressable 2.9.1 fix several advisories, including Critical and High ones in Active Storage, Strong Parameters and Action Cable. No configuration change is needed. ([#414](https://github.com/grafficmedia/parletto-core/pull/414))
- Sign-in and password-reset attempts are also limited per email address, so guesses spread over many IP addresses still stop. ([#298](https://github.com/grafficmedia/parletto-core/pull/298))
- Guests no longer learn about people outside their channels through user groups or custom emoji. ([#278](https://github.com/grafficmedia/parletto-core/pull/278))
- Bot tokens are rate-limited: 30 writes and 300 reads a minute per bot, and repeated bad tokens from one address are refused. ([#279](https://github.com/grafficmedia/parletto-core/pull/279))
- Drafts are kept per user, so the next person on a shared browser doesn't see them. Drafts saved before this release are dropped once. ([#239](https://github.com/grafficmedia/parletto-core/pull/239))
- Saving your settings no longer sends back your password hash. ([#178](https://github.com/grafficmedia/parletto-core/pull/178))
- Changing your email or password needs your current password. ([#178](https://github.com/grafficmedia/parletto-core/pull/178))
- Removing someone from an organization, or leaving a private channel, stops their live updates at once. ([#155](https://github.com/grafficmedia/parletto-core/pull/155))
- A deleted channel's messages and polls can no longer be read or changed through the API. ([#131](https://github.com/grafficmedia/parletto-core/pull/131))
- Only the right people can add members to or rename a channel, and nobody can add people to a DM. ([#130](https://github.com/grafficmedia/parletto-core/pull/130))
- A deleted message's text is no longer sent to other channel members. ([#122](https://github.com/grafficmedia/parletto-core/pull/122))
- Deleting a message deletes its files. ([#121](https://github.com/grafficmedia/parletto-core/pull/121))
- Switching to an organization you don't belong to no longer returns its details. ([#119](https://github.com/grafficmedia/parletto-core/pull/119))
- Live updates for private channels and DMs go only to their members. ([#109](https://github.com/grafficmedia/parletto-core/pull/109))
- Marking a channel read over the WebSocket can no longer add you to a channel. ([#110](https://github.com/grafficmedia/parletto-core/pull/110))
- Files posted in a private channel or DM are served only to its members. ([#114](https://github.com/grafficmedia/parletto-core/pull/114))
- The same rule applies on the R2 asset CDN. **Upgrading:** set the asset Worker's new `APP_ORIGIN` variable and redeploy it, or attachments fail to load (see `workers/asset-auth/README.md`). ([#118](https://github.com/grafficmedia/parletto-core/pull/118))
- Only public channels can be joined with `POST /api/v1/channels/:id/join`. ([#111](https://github.com/grafficmedia/parletto-core/pull/111))
- Private channels and DMs are checked against channel membership on every API endpoint and live channel. Non-members get a `404`. ([#112](https://github.com/grafficmedia/parletto-core/pull/112))
- Unarchiving a channel needs the same permission as archiving it. ([#112](https://github.com/grafficmedia/parletto-core/pull/112))
- The file download and delete endpoints only reach the current organization's uploads. ([#112](https://github.com/grafficmedia/parletto-core/pull/112))
- Downloading a file in a message needs membership of its channel, and a sent file can't be deleted through the upload endpoints. ([#112](https://github.com/grafficmedia/parletto-core/pull/112))
- Organization endpoints answer `404` for organizations you don't belong to, and only owners can change the icon. ([#112](https://github.com/grafficmedia/parletto-core/pull/112))
- Typing indicators reject people removed from the organization. ([#112](https://github.com/grafficmedia/parletto-core/pull/112))
- Files sent from the composer are properly linked to their message, so the channel checks apply to them. A data migration relinks existing messages on the first boot after upgrading. ([#117](https://github.com/grafficmedia/parletto-core/pull/117))
- Password reset links no longer contain the password hash. Links sent before this release stop working, so request a new one. ([#115](https://github.com/grafficmedia/parletto-core/pull/115))
- The image runs on Ruby 3.4.13, which fixes CVE-2026-132825, a remote code execution vulnerability in Ruby's Regexp and String in 3.4.7. Pulling the new image is enough; no configuration change is needed. Brakeman 8.1.1, which checks for it, is in the CI gate.

### Fixed

- Web Push reaches an installed app (PWA) that is open in the background: only a visible Parletto tab counts as "already seeing it". ([#419](https://github.com/grafficmedia/parletto-core/pull/419))
- A mention no longer shows twice, once in-app and once as a push, when a hidden tab has push on. ([#432](https://github.com/grafficmedia/parletto-core/pull/432))
- No bare "0" badges: the Pinned count and the dashboard's unread channels hide at 0. ([#494](https://github.com/grafficmedia/parletto-core/pull/494))
- On iPhone the app fits the visible screen and keeps clear of the notch and the home indicator. ([#450](https://github.com/grafficmedia/parletto-core/pull/450))
- `parletto:doctor` no longer says notifications when Parletto is closed are off with `DISABLE_SSL=true` (browsers allow them on https:// and http://localhost), and a `localhost` `ACTION_MAILER_HOST` with SMTP and `DISABLE_SSL=true`, a local trial capturing mail, is a Host warning instead of a failure.
- A full disk no longer floods the log or hides behind a healthy status. A job runner process (Solid Queue's supervisor, worker, dispatcher or scheduler) that can't start is retried after 1, 2, 4… up to 60 seconds instead of every second, and the failure is logged once on one line that points to `bin/rails parletto:doctor` (its Disk space line), not as a full backtrace each time; in the Docker image a supervisor that can't start no longer stops the web server. On SQLite, `/up` answers 503 when the database can't be written, so `docker compose ps` shows the container unhealthy. A page that fails to load shows the error page instead of redirecting, which on a full disk sent `/login` round in a redirect loop.
- Leaving Parletto in Chrome (another site, or a full page load inside the app) no longer keeps you online for up to ten minutes. Chrome keeps the old page in its back/forward cache with its live connection open; the page now closes it when it goes into the cache, and reconnects and catches up if you come back with Back.
- A notification for a mention (an @name, @channel or @here, a user group or a keyword) keeps its own place on the device: a later post in the same channel or reply in the thread no longer replaces it. Its push and native push are titled like the in-app one, "Ada Admin mentioned you in General". Mentions in DMs still group with the conversation.
- In-app browser notifications show on every page, not only with a channel open. A tab in the background on the sidebar screen of a phone, the dashboard, Unreads, Mentions, People or Settings showed none, so a device with notifications allowed but push off missed them; the channel or thread you are viewing still shows none.
- With a thread open, another person's edit or delete of a reply shows in the panel right away, and those made while the connection was down show once it reconnects; in the channel, an edit or delete of a message further back than the newest page shows live too. The thread read `GET /api/v1/channels/:channel_id/messages/:id/thread` says `synced_at`, and with `after_id` it takes `changed_since` and `changed_from_id` and returns `changed` and `changed_has_more`, as the channel's `after_id` read does.
- The thread bell in the message hover bar shows whether you follow the thread, and clicking it does what it shows. ([#420](https://github.com/grafficmedia/parletto-core/pull/420))
- A plain channel message now sends a push to members on "All messages" who have Parletto closed. ([#418](https://github.com/grafficmedia/parletto-core/pull/418))
- Only real mentions are shown as mention chips, so an email address or `@word` in text stays plain. ([#408](https://github.com/grafficmedia/parletto-core/pull/408))
- The phone organization menu no longer repeats links that are already in the sidebar. ([#407](https://github.com/grafficmedia/parletto-core/pull/407))
- The installed app and the mobile send button use Parletto plum instead of the old teal. ([#400](https://github.com/grafficmedia/parletto-core/pull/400))
- A reply in a muted thread no longer raises its badge unless it mentions you. ([#397](https://github.com/grafficmedia/parletto-core/pull/397))
- Unread badges leave out archived and deleted channels. ([#395](https://github.com/grafficmedia/parletto-core/pull/395))
- An @mention of someone who muted the channel or thread raises their unread count, as mentions should. ([#393](https://github.com/grafficmedia/parletto-core/pull/393))
- Marking a thread read no longer takes unrelated messages off the channel's unread count. ([#390](https://github.com/grafficmedia/parletto-core/pull/390))
- The thread panel no longer offers a reply box in an archived channel. ([#389](https://github.com/grafficmedia/parletto-core/pull/389))
- An archived channel refuses new messages, replies and polls through the API (`403`). ([#387](https://github.com/grafficmedia/parletto-core/pull/387))
- A bot's retried forward with the same `Idempotency-Key` no longer posts twice. ([#380](https://github.com/grafficmedia/parletto-core/pull/380))
- Opening your thread after its first reply clears the channel's badge. ([#368](https://github.com/grafficmedia/parletto-core/pull/368))
- Deleting a message takes it off unread badges. ([#366](https://github.com/grafficmedia/parletto-core/pull/366))
- All unreads no longer comes up empty when a badge counts a reply that is only in a thread. ([#357](https://github.com/grafficmedia/parletto-core/pull/357))
- Replies from others show up live in an open thread. ([#356](https://github.com/grafficmedia/parletto-core/pull/356))
- Malformed message and reaction payloads get a `4xx` that says what to fix, instead of a `500` or a silent no-op. ([#340](https://github.com/grafficmedia/parletto-core/pull/340))
- The composer's "Create poll" and "Send later" buttons line up with the editor toolbar. ([#338](https://github.com/grafficmedia/parletto-core/pull/338))
- A malformed JSON body to `/api/v1` is a `400` instead of a `500`. ([#336](https://github.com/grafficmedia/parletto-core/pull/336))
- Thread notifications go only to the people who wrote in the thread, not every channel member. ([#312](https://github.com/grafficmedia/parletto-core/pull/312))
- Devices whose session expired stop getting push notifications. ([#307](https://github.com/grafficmedia/parletto-core/pull/307))
- Signed-out devices stop receiving live updates at once. ([#287](https://github.com/grafficmedia/parletto-core/pull/287))
- Members no longer receive other people's email addresses; only owners do. ([#265](https://github.com/grafficmedia/parletto-core/pull/265))
- Opening a channel marks it read even when the live connection is slow to open. ([#227](https://github.com/grafficmedia/parletto-core/pull/227))
- Typing right after the edit dialog opens adds to the end of the message. ([#220](https://github.com/grafficmedia/parletto-core/pull/220))
- A restored draft puts the caret after its text. ([#218](https://github.com/grafficmedia/parletto-core/pull/218))
- Upgrade log lines use the singular for a count of one. ([#203](https://github.com/grafficmedia/parletto-core/pull/203))
- Screen readers get the sidebar as a named navigation with readable unread counts. ([#205](https://github.com/grafficmedia/parletto-core/pull/205))
- Screen readers get the message list as a named chat log, one article per message. ([#199](https://github.com/grafficmedia/parletto-core/pull/199))
- On desktop the content pane no longer slides in after every page load. ([#198](https://github.com/grafficmedia/parletto-core/pull/198))
- Screen readers announce notices shown as toasts. ([#197](https://github.com/grafficmedia/parletto-core/pull/197))
- Screen readers announce @mention suggestions in the composer. ([#193](https://github.com/grafficmedia/parletto-core/pull/193))
- `docker compose up --build` no longer prints about 1,300 npm warnings. ([#192](https://github.com/grafficmedia/parletto-core/pull/192))
- Reaction pills are easier to tap on phones. ([#190](https://github.com/grafficmedia/parletto-core/pull/190))
- The settings gear and your avatar are easier to tap on phones. ([#191](https://github.com/grafficmedia/parletto-core/pull/191))
- Screen readers name the message composer. ([#189](https://github.com/grafficmedia/parletto-core/pull/189))
- The organization dashboard can be reached on phones through a new "Home" row. ([#188](https://github.com/grafficmedia/parletto-core/pull/188))
- Choosing a reaction in the phone message sheet closes the sheet. ([#187](https://github.com/grafficmedia/parletto-core/pull/187))
- The phone message options sheet works as a proper dialog for screen readers and the keyboard. ([#186](https://github.com/grafficmedia/parletto-core/pull/186))
- Sidebar buttons and rows are easier to tap on phones. ([#185](https://github.com/grafficmedia/parletto-core/pull/185))
- The only owner of an organization can no longer leave it or demote themselves because they own another organization. ([#184](https://github.com/grafficmedia/parletto-core/pull/184))
- Small close buttons are easier to tap on phones. ([#183](https://github.com/grafficmedia/parletto-core/pull/183))
- Header, thread and composer controls are easier to tap on phones. ([#182](https://github.com/grafficmedia/parletto-core/pull/182))
- On phones, every in-app link opens its page, not only sidebar rows. ([#179](https://github.com/grafficmedia/parletto-core/pull/179))
- The sign-up link for an invitation that wasn't emailed is shown on the page instead of in a toast that covered the list. ([#175](https://github.com/grafficmedia/parletto-core/pull/175))
- Inviting a member no longer fails with a `500` when the SMTP server refuses the email. The invitation is saved and its link shown. ([#174](https://github.com/grafficmedia/parletto-core/pull/174))
- The docs say to run `docker compose up -d` after changing `.env`, since `docker compose restart` keeps the old settings. ([#172](https://github.com/grafficmedia/parletto-core/pull/172))
- With `PARLETTO_SIGNUP=invite_only`, people who may not create organizations no longer see "Create new organization". ([#171](https://github.com/grafficmedia/parletto-core/pull/171))
- Mobile fixes: long poll options wrap, the poll dialog fits the screen, and member actions are easier to tap. ([#167](https://github.com/grafficmedia/parletto-core/pull/167))
- The README's upgrade, roll back and backup steps were tested end to end and fixed. `backups/` is now kept out of Docker images; if you built from source after making backups in the checkout, rebuild and delete the old images. ([#166](https://github.com/grafficmedia/parletto-core/pull/166))
- The README explains how to run the published image on arm64 hosts. ([#165](https://github.com/grafficmedia/parletto-core/pull/165))
- The phone composer's send button no longer runs off the screen. ([#164](https://github.com/grafficmedia/parletto-core/pull/164))
- Threads with more than 50 replies load their older replies. ([#158](https://github.com/grafficmedia/parletto-core/pull/158))
- "Jump to latest messages" removes the old message from the address bar. ([#160](https://github.com/grafficmedia/parletto-core/pull/160))
- The server log no longer warns "Unknown parser strategy: plain_text" for every message. ([#159](https://github.com/grafficmedia/parletto-core/pull/159))
- A deleted message no longer takes new thread replies. ([#157](https://github.com/grafficmedia/parletto-core/pull/157))
- An open thread panel no longer hides the channel header's buttons on desktop. ([#156](https://github.com/grafficmedia/parletto-core/pull/156))
- Pressing Enter right after typing no longer sends the message without its last characters. ([#146](https://github.com/grafficmedia/parletto-core/pull/146))
- Channel names are unique within an organization, ignoring case. **Upgrading:** the migration renames later duplicates, for example to "Design (2)", and deletes nothing. ([#145](https://github.com/grafficmedia/parletto-core/pull/145))
- Emptying your description and saving clears it. ([#144](https://github.com/grafficmedia/parletto-core/pull/144))
- Scrolling up in a channel loads older messages again. ([#153](https://github.com/grafficmedia/parletto-core/pull/153))
- Logged-out pages no longer log a `401` for the current user. ([#143](https://github.com/grafficmedia/parletto-core/pull/143))
- @mentions no longer disappear from message previews and notifications. ([#142](https://github.com/grafficmedia/parletto-core/pull/142))
- Files uploaded in the composer and never sent are deleted. ([#141](https://github.com/grafficmedia/parletto-core/pull/141))
- Uploading a profile photo no longer discards your other unsaved changes. ([#140](https://github.com/grafficmedia/parletto-core/pull/140))
- Uploading a profile photo or organization icon no longer logs a failed job. ([#139](https://github.com/grafficmedia/parletto-core/pull/139))
- Channels can be renamed from the app, and the new name shows for everyone without a reload. ([#138](https://github.com/grafficmedia/parletto-core/pull/138))
- Removing a pending image from the composer really removes it. ([#137](https://github.com/grafficmedia/parletto-core/pull/137))
- A deleted channel can no longer be changed through the API. ([#136](https://github.com/grafficmedia/parletto-core/pull/136))
- Being added to a channel or DM adds it to your sidebar live. ([#135](https://github.com/grafficmedia/parletto-core/pull/135))
- The channel menu has "Members" and "Add people", so people can be added after a channel is created. ([#134](https://github.com/grafficmedia/parletto-core/pull/134))
- Private channels can be created from the app again. ([#133](https://github.com/grafficmedia/parletto-core/pull/133))
- Images waiting in the composer have a remove button, and removed uploads are deleted from the server. ([#132](https://github.com/grafficmedia/parletto-core/pull/132))
- A link to a channel that doesn't exist or that you can't see shows "Channel not found". ([#129](https://github.com/grafficmedia/parletto-core/pull/129))
- The Mentions page lists only mentions from the organization you're in. ([#98](https://github.com/grafficmedia/parletto-core/pull/98))
- The README's build-from-source steps create `.env` first. ([#101](https://github.com/grafficmedia/parletto-core/pull/101))
- A missing or invalid CSRF token is a `422`, or a redirect to sign in, instead of a `500`. ([#103](https://github.com/grafficmedia/parletto-core/pull/103))
- Losing access to a channel while it is open shows "Channel not found" with a way back, instead of silent failures. ([#120](https://github.com/grafficmedia/parletto-core/pull/120))
- The remove button on a file in the composer or edit dialog shows up again. ([#120](https://github.com/grafficmedia/parletto-core/pull/120))
- In production, a missing record, an invalid record or a missing parameter gives a `404`, `422` or `400` instead of a `500`. ([#106](https://github.com/grafficmedia/parletto-core/pull/106))
- Adding people to a channel works again. ([#125](https://github.com/grafficmedia/parletto-core/pull/125))
- Editing or deleting someone else's message says why it was refused. ([#127](https://github.com/grafficmedia/parletto-core/pull/127))
- A deleted message can no longer be edited. ([#126](https://github.com/grafficmedia/parletto-core/pull/126))
- Reactions on a deleted message can no longer be added or removed. ([#128](https://github.com/grafficmedia/parletto-core/pull/128))
- With SQLite, posting and the Threads badge no longer slow down as the message history grows. Nothing ever analyzed the database, so SQLite planned two queries without statistics and read every message on the server: once per post for the unread mention counts, and in every open tab on each thread reply for the Threads badge. At 40,000 messages the badge took 0.8 s and a post spent 76 ms in the database. Analyzed, they take 14 ms and 8 ms. A new hourly task runs SQLite's `PRAGMA optimize`, which analyzes only the tables that need it. PostgreSQL keeps its own statistics and is unchanged. No migration.
- The app's log no longer grows for as long as the server runs. Docker keeps a container's output forever unless told otherwise, and with 20 people posting about once a second the request log grew 13 MB an hour, about 2 GB a week, on a 10 GB minimum disk. `docker-compose.yml` now keeps the newest 50 MB (5 files of 10 MB), which `docker compose logs` still shows. It applies on the next `docker compose up -d`.
- The WebSocket database (`production_cable.sqlite3`) no longer grows to gigabytes. Solid Cable kept every live update for a day, one row per recipient, though nothing reads one again after a few seconds: with 20 people posting about once a second it grew 130 MB an hour, toward ~3 GB on a 10 GB minimum disk. It now keeps an hour. The file keeps its size until it is compacted, which `docker compose exec web sqlite3 /rails/storage/production_cable.sqlite3 VACUUM` does in a few seconds. No migration.
- `bin/backup` no longer fails when someone uploads a file while it copies the uploads. All of an organization's files share one directory, so any upload during the copy made tar exit with `file changed as we read it` and the backup kept nothing: with steady uploads, no backup made while the app ran ever succeeded, nightly cron runs included.
- An upload that fails part-way, for example on a full disk, no longer leaves its database row and a partial file behind for good. The failed upload removes both, and the hourly sweep of abandoned uploads also clears what a server killed mid-upload leaves.
- Editing a message no longer deletes its files after a restore under a new `SECRET_KEY_BASE` (or a change of it in place). The files' signed links in the message no longer verified, so the edit dropped them from the message and purged them within seconds. Now each file is found again by its key in the organization and its link is signed again before a message or its edit history is saved, and a file the message still names is never purged.
- A Docker Compose install with `TLS_DOMAIN` set is healthy again. Its healthcheck went through Thruster, which answers a plain-HTTP request for `localhost` with 421, so `docker compose ps` said `unhealthy` forever and `bin/restore` and `docker compose up --wait` exited 1 after doing their work. The healthcheck in `docker-compose.yml` now asks Puma on port 3000 directly. If you overrode the healthcheck in `docker-compose.override.yml` to work around this, you can delete the override.
- On a phone, back from a thread goes back to where you opened it: the Threads page (on the same rows), Your Mentions, Saved, Unreads or the channel. It went to the channel every time. The header's back button, Android's back button and the browser's back gesture now agree. Back from a thread opened from a link or a notification still goes to its channel.
- Messages posted while live updates could not be written, for example on a full disk, now reach open pages once writes work again. Pages showed nothing of them until a reload, and the log was silent. The first failure is now logged on one line, and when writes recover, open pages and the apps reconnect and fetch what they missed.
- `bin/restore` says so when it fails while replacing the data, for example with `no space left on device`: the app is stopped, only part of the backup is in place, don't start it, free space and run `bin/restore` again. It used to end with Docker's error alone, and the app started after that came up healthy and empty, with the doctor showing no failure.
- On PostgreSQL, a `bin/restore` stopped by a full `parletto_postgres` volume now names that volume, with its `df` command, and warns that the app would look complete while missing its unique indexes and foreign keys. It used to point at the storage volume, which had room, and said the app would come up empty: started anyway, it came up healthy with every row, the doctor showing no failure, and duplicates accepted. ([#571](https://github.com/grafficmedia/parletto-core/pull/571)) No migration.

### Dependencies

- Puma 8.1.2, for [GHSA-4v6q-hvv7-49h9](https://github.com/advisories/GHSA-4v6q-hvv7-49h9): a TLS connection that hit a fatal OpenSSL read error was held until `first_data_timeout` instead of closed. Also bootsnap 1.26.2, Thruster 0.1.28, aws-sdk-s3 1.245.1, aws-sdk-core 3.272.0 and selenium-webdriver 4.53.0.
- image_processing 2.2.2, lucide-react 1.77.0, TanStack Query 5.108.3, React Router 7.18.6, tailwind-merge 3.7.1 and Vite 8.3.8.

## [0.1.2] - 2026-10-22

### Added

- A Code of Conduct, a pull request template, a feature request issue template and an issue chooser for contributors.

### Fixed

- `bin/setup` / `bin/rails db:seed` seed demo messages again (in General, Tech Talk, a thread and a DM) instead of leaving every channel empty.
- robots.txt, icons, the web manifest and error pages are now cached for 5 minutes instead of a year, so changes reach browsers and CDNs quickly. Fingerprinted assets are still cached for a year, now marked `immutable`.
- Mobile channel, thread and DM views at phone widths: long URLs and code blocks no longer make the conversation scroll sideways (code blocks scroll on their own), the composer starts one line tall so messages stay visible with the keyboard open, the layout uses the dynamic viewport height so iOS Safari's toolbar no longer covers the input, attachment previews in the composer are capped in height, the image viewer shows one close button, the send button has an accessible name, and the organization switcher no longer cuts off "Create new organization".
- Mobile fixes for forms and settings. Inputs are 16px on small screens, so iOS Safari no longer zooms on focus. Reloading `/user/settings/about` no longer 404s. The delete-organization dialog header no longer shows on the page. The member invite form and member list fit at 390px. The password pages fill the viewport. Onboarding shows the correct member count.
- The mobile composer's send button now shows a paper-plane icon instead of one that looked like a warning triangle.
- Boot logs no longer say "Active Storage configured for R2" on installs that store uploads on local disk. The note now appears only when the `r2` service is in use.
- Asset builds (`assets:precompile`, `vite:build`) now stop within seconds with a clear error when `node_modules/.bin/vite` is missing. Previously `npx vite` could fall back to the vite_ruby binstub and call itself until the Docker VM ran out of memory. Vite now runs from `node_modules/.bin/vite` directly, and the Docker build no longer runs `npm ci` a second time during precompile.

## [0.1.1] - 2026-10-22

### Changed

- Docker images are published only for release tags; `latest` now tracks the newest release.

### Fixed

- iOS Safari 16.4–17.1 and Chrome 111–119 (older Android phones) can open Parletto again instead of getting a 406 "browser not supported" page.
- On phones, the long-press message menu (reply in thread, react, edit, delete) now stays open after the finger lifts.

## [0.1.0] - 2026-10-22

First tagged release.

### Added

- Team chat with organizations, public channels, direct messages and threaded replies.
- @mentions, emoji reactions, message editing with version history, and file attachments.
- Real-time delivery over WebSockets (Action Cable with Solid Cable, no Redis needed).
- Self-hosting with one command: `docker-compose.yml` and a prebuilt `linux/amd64` image on GHCR (`latest` for `main`, `sha-<commit>` and `vX.Y.Z` tags).
- Uploads stored on local disk and served by the app when Cloudflare R2 is not configured.
- Unsent message drafts are saved in the browser and restored when you come back.
- URLs pasted or typed into the composer become links.
- Parletto reopens the organization you last used after logging in, on a bare `/` and after creating a new organization.

### Changed

- The front end is now entirely React; the old Stimulus, Turbo and importmap code is gone.
- Demo users are seeded only in development.
- The old sign-up URL `/users/new` redirects to `/signup`.

### Fixed

- Saving an edited message, and live updates right after signing in.
- Sending a message is blocked until its attachment uploads have finished.
- Tapping beside an image closes the image dialog.
- Reloading a thread URL opens the thread panel.
- Production cache, queue and cable databases each use their own migrations.

### Security

- Sign-up is rate-limited like sign-in and password reset.
- The Content Security Policy uses a random nonce per request instead of the session id.
- Credential keys are excluded from Docker images.
- CI runs Brakeman, bundler-audit and npm audit, and Dependabot keeps dependencies current.

[Unreleased]: https://github.com/Graffic-Applications/parletto-core/compare/v0.1.19...HEAD
[0.1.19]: https://github.com/Graffic-Applications/parletto-core/compare/v0.1.18...v0.1.19
[0.1.18]: https://github.com/Graffic-Applications/parletto-core/compare/v0.1.17...v0.1.18
[0.1.17]: https://github.com/Graffic-Applications/parletto-core/compare/v0.1.16...v0.1.17
[0.1.16]: https://github.com/Graffic-Applications/parletto-core/compare/v0.1.15...v0.1.16
[0.1.15]: https://github.com/Graffic-Applications/parletto-core/compare/v0.1.14...v0.1.15
[0.1.14]: https://github.com/Graffic-Applications/parletto-core/compare/v0.1.13...v0.1.14
[0.1.13]: https://github.com/Graffic-Applications/parletto-core/compare/v0.1.12...v0.1.13
[0.1.12]: https://github.com/Graffic-Applications/parletto-core/compare/v0.1.11...v0.1.12
[0.1.11]: https://github.com/Graffic-Applications/parletto-core/compare/v0.1.10...v0.1.11
[0.1.10]: https://github.com/Graffic-Applications/parletto-core/compare/v0.1.9...v0.1.10
[0.1.9]: https://github.com/Graffic-Applications/parletto-core/compare/v0.1.8...v0.1.9
[0.1.8]: https://github.com/Graffic-Applications/parletto-core/compare/v0.1.7...v0.1.8
[0.1.7]: https://github.com/Graffic-Applications/parletto-core/compare/v0.1.6...v0.1.7
[0.1.6]: https://github.com/Graffic-Applications/parletto-core/compare/v0.1.5...v0.1.6
[0.1.5]: https://github.com/Graffic-Applications/parletto-core/compare/v0.1.4...v0.1.5
[0.1.4]: https://github.com/Graffic-Applications/parletto-core/compare/v0.1.3...v0.1.4
[0.1.3]: https://github.com/Graffic-Applications/parletto-core/compare/v0.1.2...v0.1.3
[0.1.2]: https://github.com/Graffic-Applications/parletto-core/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/Graffic-Applications/parletto-core/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/Graffic-Applications/parletto-core/releases/tag/v0.1.0
