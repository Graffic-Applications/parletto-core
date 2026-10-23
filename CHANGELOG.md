# Changelog

All notable changes to Parletto Core are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).
Docker images for each release are published as `ghcr.io/grafficmedia/parletto-core:vX.Y.Z`.

## [Unreleased]

### Added

- Typing indicators: channels, DMs and threads show "Ana is typing…" (or "Ana and Ben are typing…", "Several people are typing…") above the composer while other members are writing. Pings go over a new `TypingChannel` Action Cable channel, limited to channel members, and nothing is stored. An indicator disappears when that person sends, clears the composer, or stops typing for 5 seconds.
- The browser tab shows your unread message count: the title is prefixed with "(N) " and the favicon gets a red dot. Both clear once everything is read.
- An organization dashboard on the landing page (`/`, `/channels`, `/organizations/:id`) instead of an automatic jump to #General. It has three widgets: unread channels and DMs (muted ones are left out), your recent mentions, and the threads you're in, newest reply first. Each entry links to its channel or thread, and the widgets refresh when new messages, mentions or thread replies arrive. The data comes from a new `GET /api/v1/dashboard` endpoint. Owner-customizable widgets come later.
- First-run nudges. On an instance with no accounts yet, `/login` redirects to `/signup`, so the first visitor lands on the page that creates the first account. On the dashboard, an owner who is the only member of their organization sees an "Invite your team" card that links to Organization Settings → Members. It goes away once someone else joins or a pending invitation exists. `GET /api/v1/dashboard` has a new `invite_team` flag for this.
- Polls. The chart button next to the channel and DM composer opens "Create a poll": a question and 2 to 10 options. The poll is posted as your message. Members of the channel pick one option, and picking another moves their vote. Counts and percentages update live for everyone in the channel, and your own choice is ticked. Polls can be deleted but not edited. New endpoints are `POST /api/v1/channels/:channel_id/polls` and `POST /api/v1/channels/:channel_id/polls/:id/vote`, both limited to channel members of the current organization. Closing a poll after a set time and the "pollbot" mention come later.

- Link previews: the first http(s) link in a channel message, DM or thread reply gets a compact card under the message with the site name, page title and description. A background job (`LinkPreviewJob`) fetches the page after the message is sent and pushes the preview to everyone who can see the channel. Editing the message re-checks the link and updates or removes the card. Fetching is guarded against SSRF: only http and https on the default ports, the host must resolve only to public addresses (private, loopback, link-local and other internal IPv4/IPv6 ranges are refused) and the connection goes to the address that was checked, every redirect is checked again (at most 3), there are short timeouts, and the response is capped at 1 MB of HTML. The preview image URL is stored but not shown yet. To hide previews, turn off "Show link previews" in Settings → About Me.
- SMTP can be configured with environment variables (`SMTP_ADDRESS`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `SMTP_AUTHENTICATION`, `SMTP_FROM`), so docker compose installs no longer need encrypted credentials to send email. Each variable takes precedence over the matching `smtp` credentials key. They are listed, commented out, in `.env.example`.
- `bin/rails parletto:reset_password EMAIL=...` lets the server operator reset a password without email. Run it in the container with `docker compose exec web bin/rails parletto:reset_password EMAIL=ana@example.com`. It signs that user out of all sessions and prints a one-time reset link, valid for 15 minutes, built from `ACTION_MAILER_HOST` or from `BASE_URL=` if given. The new password is chosen in the browser, so it never appears in shell history. An unknown email exits with status 1. The README's self-host section documents it under "Reset a user's password".
- README: step-by-step upgrade instructions for Docker Compose under "Upgrade". Back up the storage volume (stop the app, then `docker compose cp web:/rails/storage ./backups/...`), pull or build the new image, `docker compose up -d`, check the migrations in `docker compose logs web`, and roll back from the backup if needed. Upgrading from 0.1.2 runs the attachment backfill (`RelinkMessageAttachmentEmbeds`, see Security) once, on the first boot, before the server starts. It logs a line such as `Relinked 6 attachments in 3 rich texts (0 attachments matched no file)`. This upgrade was tested on a 0.1.2 Docker Compose install with a private channel, a DM and image and file attachments. After the upgrade, members still see every file and non-members get 404.

### Changed

- Without SMTP configured, production no longer falls back to SendGrid with no login. It logs one warning at boot and sends no email. Inviting a member still creates the invitation and shows the sign-up link to share, and the forgot-password screen says email is not configured instead of failing.
- Redesigned login, sign-up, forgot password and reset password screens. On large screens they show a plum brand panel beside the form. On phones they are a single column with the logo above the form card. Fields, links and behavior are unchanged.

### Removed

- The unused `POST /api/v1/organizations/:organization_id/files`, `GET .../files/download` and `DELETE .../files/:id` endpoints. Files uploaded through them got a random storage key outside `organizations/:id/files/`, so they could never be downloaded or deleted again. The composer uploads, downloads and removes files through `/organizations/:organization_id/files`, which is unchanged.
- `GET /organizations/:organization_id/files/download` no longer takes an `sgid=` parameter. Nothing generated an sgid it could resolve, so it always answered 404. Look files up with `key=`.

### Security

- A deleted channel's messages and polls are gone for its members too. Every `/api/v1/channels/:channel_id/messages/...` and `/api/v1/channels/:channel_id/polls/...` endpoint now answers 404 for a deleted channel, like `GET /api/v1/channels/:id` already did. Before, members could still list, read, post, edit, delete and react to messages there, and create polls and vote in them.
- `PATCH /api/v1/channels/:id` checks who may add members (`member_ids`) or rename the channel (`channel[name]`). Before, any member of any channel could do both, so a DM member could add someone else to a 1:1 DM, who could then read its whole history. DMs and group DMs now answer 403 Forbidden to both, for everyone: a different set of people is a new DM. In a private channel only the channel's creator or an organization owner may add members or rename it; other members get 403. Any member of a public channel still can. A refused request changes nothing.
- A deleted message's text no longer reaches the other channel members. The message list, thread, channel and DM endpoints, and the answer to deleting a message, now send it with empty content, and with no mentions or link preview. Before, they sent the full text and only added `deleted: true`. The UI hid it, but anyone in the channel could read it in the JSON. `GET /api/v1/channels/:channel_id/messages/:id/edit_history` now gives 404 for a deleted message unless you are its author or an organization owner. Before, it returned the current text and every earlier version. Organization owners can still click "This message was deleted" to read it, and `GET .../messages/:id` still gives it to the author and organization owners, as before.
- Deleting a message now removes its files. Before, a deleted message (channel message, DM or thread reply) kept its attachments, and anyone in the channel who had the link could still open them, through `/uploads/...` or the assets CDN. Both now answer 404 as soon as the message is deleted (`GET /api/v1/auth/asset_access` refuses the key, and so does the files download endpoint). A background job (`PurgeMessageAttachmentsJob`) then removes the files from the message and its edit history, and deletes them from storage. The deleted message keeps its text, which its author and the organization owners can still view. A file that was also pasted into another message stays available for that message. Purging a blob (deleting a pending upload, an organization, or a message's file) now also deletes the copy that R2 stores without the `organizations/` or `users/` key prefix. Before, that copy was left behind.
- `PATCH /organizations/:id/switch` gives 404 for organizations you don't belong to. Before, it refused the switch but its JSON answer still contained the other organization's full record (name, description, ...). The HTML request redirects back with "not found", as other missing records do.
- Live updates for messages in private channels and DMs now go only to the channel's members. New-message and mention notifications (with the message text), edits, deletions, reaction changes (with reactor names), thread replies and unread-count pushes used to be sent over the notifications WebSocket to every member of the organization. The UI hid them, but anyone could read them in the WebSocket frames. Public channels still notify the whole organization. Thread participants who have since left a private channel or DM no longer get its replies.
- Marking a channel as read over the notifications WebSocket no longer adds you to the channel. A client could send `mark_as_read` with any channel ID and become a member of private channels, DMs, or channels in other organizations, and then receive their messages. It now only updates channels you already belong to and ignores everything else. Joining a public channel still goes through the Join button.
- Files posted in a private channel or DM are no longer served to organization members outside that channel. Without an assets CDN (self-hosted, files on local disk), `GET /uploads/organizations/:id/files/...` only checked organization membership, so anyone in the organization with the link, including people who had left the channel, could open the file. It now returns 404 unless you are a member of a channel where a message (or an earlier version of one) contains the file, the same rule as the files API. Uploads not yet posted anywhere still open for any organization member.
- The same channel rule now applies on the assets CDN (R2 + the asset Worker). The Worker only checked that the `parletto_assets` cookie listed the file's organization, so any organization member with a link to `https://<cdn_host>/organizations/:id/files/...` could open a file posted in a private channel or DM they were not in, or had left. Before serving a file from `organizations/:id/files/`, the Worker now asks the app (`GET /api/v1/auth/asset_access?key=...`, authenticated with the same signed token) and returns 404 unless the user may read it. Answers are cached for 60 seconds per user and file. The edge cache is only used after the check. If the app cannot be reached, the Worker returns 503 and serves nothing. Organization icons and user photos are unchanged. **Upgrading:** set the Worker's new `APP_ORIGIN` var to the app's URL and redeploy it with Wrangler, or attachments return 500 (see `workers/asset-auth/README.md`).
- `POST /api/v1/channels/:id/join` now joins public channels only. Any member of an organization could call it on a DM in that organization and become a member, which gave them the DM's messages, live updates and unread pushes. DMs, private channels and deleted channels now get 403 Forbidden and no membership is created. Archived public channels can still be joined from channel search.
- Authorization audit of every API endpoint and Action Cable channel. Private channels and DMs were only checked against the organization, not the channel's members, in several places. Any member of the organization could read a private channel's or DM's message history and threads (`GET /api/v1/channels/:id/messages`, `.../messages/:id/thread`), list its members, and add themselves to it or rename it with `PATCH /api/v1/channels/:id`. They could also post, edit, delete, react, vote, mark threads read and mute threads there. All of these now need channel membership. Non-members, and users from another organization, get 404 Not Found, the same answer as for a channel that doesn't exist, so a private channel's existence isn't revealed. Endpoints that used to answer 403 for non-members (channel details, message create, reactions, edit history, polls) answer 404 too. Archiving, unarchiving, deleting, leaving and muting a private channel or DM give 404 to non-members, including organization owners who aren't in it.
- `PATCH /api/v1/channels/:id/unarchive` had no permission check at all. It now needs the same permission as archive (organization owner or channel creator).
- `GET /api/v1/organizations/:organization_id/files/download` and `DELETE /api/v1/organizations/:organization_id/files/:id` looked up any file by id, in any organization. Any signed-in user could get a download link for, or permanently delete, any attachment, organization icon or profile photo. They now only see the current organization's uploaded files and give 404 for anything else.
- Files in messages are limited to the message's channel. Downloading a file embedded in a message (by id, key or signed id, from the API or the composer endpoint) needs membership of that channel. A file already in a message can no longer be deleted through the files endpoints, which only remove pending composer uploads. Before, any organization member could delete any file in the organization, including other people's attachments.
- `/api/v1/organizations/:id` endpoints (show, switch, icon, members, invitations, member management) give 404 for organizations you don't belong to. Before, `show` returned any organization's details and `POST /api/v1/organizations/:id/icon` let any signed-in user replace any organization's icon. Changing the icon now needs an organization owner (403 otherwise).
- `TypingChannel` rejects subscriptions from users who were removed from the channel's organization but still had a channel membership.
- Files sent from the composer are now really linked to their message, so the channel checks above apply to them. The upload response gave the composer a signed id that ActionText could not resolve, so each file was saved as a plain remote image with no link to its file record. In practice, every attachment in a private channel or DM was still served to any organization member (`/uploads/...` and the files download endpoint), and any organization member could permanently delete any message's attachment by its id. The upload response now carries the signed id ActionText expects. A data migration (`RelinkMessageAttachmentEmbeds`, which runs when the upgraded container starts) re-links existing messages and edit history to their files. It matches each attachment by its old signed id or by the `organizations/:id/files/...` key in its URL, within the message's organization. Only the attachment's signed id is rewritten and only links are added. No message or file is deleted, and running it again changes nothing. Editing out an attachment no longer risks deleting the file while an earlier version of the message still shows it.
- Password reset links no longer contain the user's bcrypt password hash. The token is signed but not encrypted, so anyone who saw a `/passwords/<token>/edit` link (in mail logs, proxy or access logs, or browser history) could decode it and crack the hash offline. It now holds only the bcrypt salt, which changes with every password change, so a used or outdated link still stops working. Links sent before this release no longer work, so request a new one.

### Fixed

- Uploading a profile photo or organization icon no longer logs an `ActiveStorage::AnalyzeJob` `FileNotFoundError` and a failed Solid Queue job. These files are stored without the `users/` or `organizations/` prefix of their key, and stock Active Storage reads (analysis, `blob.download`, `blob.open`, variants) now look there first and fall back to the full key, on local disk and R2 alike. New uploads get their width and height recorded. The CI test job now installs libvips, which image analysis needs. (PCORE-115)
- The remove (×) button on a pending image in the composer now really removes it. Before, the image disappeared and came back a moment later while its file was deleted on the server, so sending the message embedded a missing file. Undo brings the image back and keeps the file. (PCORE-120)
- A deleted channel can no longer be acted on through the API. Listing members, renaming or adding people (`PATCH`), muting, archiving, unarchiving, joining, leaving and deleting it again now answer 404 like `GET /api/v1/channels/:id` does, instead of still changing the channel or its memberships.
- Being added to a channel (on create, via Add People, or by joining in another tab) or having someone start a DM or group DM with you now adds it to your sidebar live; before, it only appeared after a reload. (PCORE-112)
- You can now see who is in a channel and add people after it's created. The channel actions menu (⋮) has "Members", which lists everyone in the channel, and "Add people", which opens the same picker as the post-create dialog. Before, Add People only appeared right after creating a channel, so a channel created with Skip, or a private channel, couldn't gain members. "Add people" follows the PCORE-108 rules: any member of a public channel can add people, only the creator or an organization owner can add to a private channel, and DMs and group DMs show the member list without it. `GET /api/v1/channels/:id` now includes `can_add_members`. Picking an item in the channel actions menu now closes the menu.
- You can create private channels from the app again. The create row in "Search or create channel" has a "Make this channel private" checkbox, lost when channel creation moved to React. A private channel shows a lock in the sidebar and header, and doesn't appear in other members' channel search.
- Images waiting to be sent in the composer now have a remove (×) button in their corner, like file chips. Removing a pending upload, with that button or with Backspace/Delete, now deletes the file on the server about 5 seconds later (or right away when the page or composer closes). Before, Backspace left the file stored with nothing pointing to it. Undo within those seconds keeps the file. Clearing the composer to send a message, or loading a message to edit, never deletes anything. `DELETE /organizations/:organization_id/files/:id` now only deletes your own pending uploads: uploads record who sent them, and someone else's file (or one uploaded before this change) answers 404.
- Opening a channel link directly (a shared or stale URL, or a page reload) for a channel that doesn't exist, was deleted, or is private and you're not a member now shows the "Channel not found" page, the same as clicking there inside the app. Before, the link redirected silently to the dashboard. `GET /api/v1/channels/:id` now returns 404 for a deleted channel, even to its members.
- The Mentions page only lists mentions from the organization you're in. It used to show mentions from every organization you belong to, with links that pointed at the wrong organization. Mentions in deleted messages, and in channels you've left or that were archived or deleted, are hidden too.
- README: the build-from-source Docker Compose steps now create `.env` from `.env.example` with a `SECRET_KEY_BASE` first. Before, `docker compose up -d --build` in a fresh clone stopped with `env file .env not found`.
- A request with a missing or invalid CSRF token no longer fails with 500 Internal Server Error. JSON requests get 422 with the usual `{ "success": false, "errors": [...] }` body. HTML requests are redirected to the login page with "Your session expired. Please try again." The failure is logged as a warning, not as a server error.
- Opening a private channel or DM you're not in, or a thread in one (through an in-app link, or as an organization owner), now shows "Channel not found" with an explanation and a "Back to home" button. Before, it showed a spinner and then a bare "Channel not found" with no way out. If you're removed from a channel or leave it while it's open, the next thing you do there (load or send a message, react, open or reply to a thread, vote, edit, delete) switches the page to that state, and the channel disappears from the sidebar. Before, these failed silently or showed "HTTP error! status: 404". A message or thread that was deleted while the channel is still yours now says "That message is no longer available." Unarchiving a channel without permission says that only an organization owner or the channel's creator can unarchive it, instead of "Permission denied".
- The remove (×) button on a file attached in the composer or the edit dialog shows up again. The editor redrew the attachment right after the button was added, so the button never stayed. Removing a file you just uploaded deletes the upload. Removing a file that was already in the message you're editing only takes it out of the message, and the file stays.
- In production, a missing record, an invalid record or a missing parameter no longer fails with 500 Internal Server Error or "An unexpected error occurred". The catch-all error handler was registered last, so it ran instead of the specific ones. A missing record now gives 404 (HTML requests are redirected back with "The requested resource was not found."), an invalid record gives 422 with its validation errors, and a missing parameter gives 400.
- Adding people to a channel works again, including from the "Add People to Channel" dialog right after creating a channel. `PATCH /api/v1/channels/:id` with only `member_ids` failed with 400 "Missing required parameter: channel" (500 in 0.1.2) after the members were already added, so the dialog showed an error and stayed open. A blank channel name in the same request is now ignored instead of applied.
- Editing or deleting someone else's message now says why it was refused. `PATCH` and `DELETE /api/v1/channels/:channel_id/messages/:id` answered 403 with the generic "Message could not be updated." or "Message could not be deleted." Now the body says "You can only edit your own messages." or "You can only delete your own messages.", and the app shows that message. Deleting from the thread panel used to fail silently and now shows the error too. Non-members of the channel still get 404.
- A deleted message can no longer be edited. `PATCH /api/v1/channels/:channel_id/messages/:id` on a deleted message now answers 404, even for its author, and saves nothing. Before, it saved the new text and an edit history entry, created mentions (and their notifications), queued a link preview and broadcast the edit. The edit could also re-attach files that had already been purged.
- Reactions on a deleted message can no longer be added or removed. `POST /api/v1/channels/:channel_id/messages/:id/reactions` and `DELETE /api/v1/channels/:channel_id/messages/:id/reactions/:emoji` on a deleted message now answer 404, change no reactions and broadcast nothing. Before, any channel member could react to a deleted message and the change was broadcast to the channel.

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

[Unreleased]: https://github.com/grafficmedia/parletto-core/compare/v0.1.2...HEAD
[0.1.2]: https://github.com/grafficmedia/parletto-core/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/grafficmedia/parletto-core/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/grafficmedia/parletto-core/releases/tag/v0.1.0
