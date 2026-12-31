# Slack feature-parity gaps

What Slack's help center describes for everyday use (messages, channels,
sidebar, notifications, search, profile, files) that Parletto does not have
yet, as of v0.1.49 (PCORE-973). Keyboard shortcuts and slash commands are
covered by their own tickets, and huddles, workflows, Lists, Slack Connect and
AI features are out of scope.

Ranked by value to people using Parletto every day, then by how small the
change is. Every gap below was checked against the code; the "Proof" line is
the search or file that shows it is missing.

## 1. Hide message previews in notifications

- **Slack:** Preferences → Notifications → "Include a preview of the message
  in each notification".
  <https://slack.com/help/articles/201355156-Configure-your-Slack-notifications>
- **Outcome:** someone who turns previews off gets "New message from Ana in
  #design" on their lock screen and desktop, never the message text.
- **Value:** privacy on shared screens and phone lock screens; Slack users
  look for it in the notification settings.
- **Size:** small. One user boolean, a checkbox, and three places that put the
  text in a notification.
- **Proof:** `grep -rEi "show_preview|notification_preview|include_preview" app db/schema.rb`
  finds nothing. The text always goes out: `payload_for` in
  `app/jobs/web_push_job.rb:128` (web and native push body),
  `message_preview` in `app/services/message_notification_service.rb:109`
  and `app/services/thread_reply_service.rb:161` (in-app and browser
  notifications, shown by `app/javascript/react/lib/hooks/useBrowserNotifications.ts`).
- **Where:** a `users` column next to `notification_sound`, a checkbox on
  `app/javascript/react/components/pages/UserSettingsNotificationsPage.tsx`,
  and the three payloads above dropping the text for that user. The
  per-recipient loop in `WebPushJob#recipients` already has the user.

## 2. Crop the profile photo on upload

- **Slack:** "Upload a profile photo": select a photo, "adjust the framing",
  save. <https://slack.com/help/articles/115005506003-Upload-a-profile-photo>
- **Outcome:** after picking a photo, people drag and zoom a square frame
  before it is saved, so faces aren't cut off in the round avatars.
- **Value:** every new member uploads a photo in their first session; today
  they can't choose which part of a non-square photo the avatar shows.
- **Size:** small, front end only: crop to a square canvas in the browser
  and upload the result through the existing endpoint.
- **Proof:** `grep -rli crop app/javascript` only finds the voice and video
  clip code. `handlePhotoUpload` in
  `app/javascript/react/components/forms/UserSettingsForm.tsx:60` checks the
  type and size, then uploads the file as it is
  (`usersService.uploadPhoto`, `app/javascript/react/lib/services/users.ts:147`).
- **Where:** a crop dialog opened from `handlePhotoUpload` (the dialog
  primitives are in `app/javascript/react/components/ui/dialog.tsx`), handing
  the cropped blob to `uploadPhoto`.

## 3. Channel managers

- **Slack:** channel details → About → "Managed by" → Add Channel Managers.
  Managers rename, archive, change privacy and posting permissions, and
  remove people. <https://slack.com/help/articles/8328303095443-Understand-Channel-Managers-in-Slack>
- **Outcome:** a channel's creator or an organization owner can make other
  members managers of that channel, and managers get the creator's rights
  there.
- **Value:** a team lead can run their team's private channel without being
  an organization owner, and a channel isn't orphaned when its creator
  leaves.
- **Size:** medium. A role on the membership, the permission checks, and a
  "Managed by" row in channel details.
- **Proof:** `channel_memberships` has no role column (`db/schema.rb`), and
  `grep -rEil "channel_manager|channelManager" app` finds nothing. The rights
  are hard-wired to `created_by_id` or organization owners in
  `app/models/channel.rb`: `can_be_edited_by?` (239),
  `members_removable_by?` (260), `join_leave_messages_editable_by?` (whose
  comment already calls the creator "Slack's channel managers"),
  `posting_restriction_editable_by?` and `privacy_editable_by?` (307), which
  allow owners only.
- **Where:** a `manager` flag on `ChannelMembership`, those methods in
  `app/models/channel.rb` accepting it, the creator becoming the first
  manager, and the `can_*` flags in
  `app/controllers/api/v1/channels_controller.rb:219` following along. The
  UI goes in `app/javascript/react/components/dialogs/ChannelDetailsDialog.tsx`.

## 4. Custom emoji aliases

- **Slack:** Customize workspace → Add Alias: a second code for an existing
  emoji (custom or standard).
  <https://slack.com/help/articles/206870177-Add-custom-emoji-and-aliases-to-your-workspace>
- **Outcome:** an organization adds `:lgtm:` as another name for `:+1:` or
  for a custom emoji, and it works in the composer, the picker search and
  reactions.
- **Value:** teams moving from Slack bring aliases their habits depend on;
  imported messages and reactions that use them show as plain `:lgtm:` text.
- **Size:** small. An alias target on the emoji row and the client's
  name lookup resolving it.
- **Proof:** `custom_emojis` is only `organization_id`, `created_by_id` and
  `name` (`db/schema.rb`), and `grep -rEil "alias" app/models/custom_emoji.rb
  app/javascript/react/lib/utils/customEmoji.ts
  app/javascript/react/components/pages/OrganizationSettingsEmojiPage.tsx`
  finds nothing.
- **Where:** `app/models/custom_emoji.rb` (an alias row points at a standard
  emoji or another custom emoji instead of having an image),
  `app/controllers/api/v1/custom_emojis_controller.rb`, the lookup in
  `app/javascript/react/lib/utils/customEmoji.ts` and the "Add alias" form on
  `OrganizationSettingsEmojiPage.tsx`.

## 5. Display name separate from full name

- **Slack:** a required full name plus an optional display name ("Ana") that
  people @mention and that messages show.
  <https://slack.com/help/articles/216360827-Change-your-display-name>
- **Outcome:** people keep "Ana Martínez Ruiz" as their full name on their
  profile and in search, and appear as "Ana" next to their messages and in
  @mentions.
- **Value:** large organizations with long or duplicate names; Slack
  imports carry both names and Parletto keeps only one.
- **Size:** medium to large. A column is small, but every place that shows a
  person's name has to pick one, and mentions match on it.
- **Proof:** `users` has a single `name` column (`db/schema.rb`);
  `grep -rn "display_name" app --include=*.rb` only finds a DM's title and
  an alias of `user.name` in `app/controllers/api/v1/messages_controller.rb:709`.
  Messages show `user.name` (`Message#author_name`, `app/models/message.rb:636`;
  `app/presenters/message_presenter.rb:221`).
- **Where:** a `display_name` column and `User#shown_name` used by
  `Message#author_name`, `MessagePresenter` and the mention autocomplete
  (`app/javascript/react/components/messages/MentionAutocompleteDropdown.tsx`),
  the field in `UserSettingsForm.tsx`, and `SlackImport#display_name`
  (`app/services/slack_import.rb:531`), which today picks one of Slack's
  `real_name` and `display_name`, filling both.

## Checked and already in Parletto

So nobody files these again: Unreads only, sidebar sections and
sorting, starred channels, bookmarks, canvases and documents, user groups,
edit history, scheduled messages, drafts and Sent, saved items with
completed state, reminders, forward, polls, clips, custom emoji, webhooks,
DND schedule and pause, custom status with expiry, manual away, pronouns,
title, local time, notification levels per channel including mute, thread
follow and mute, keyword notifications, Activity (mentions and reactions),
mark unread, @channel confirmation, "also send to channel", link preview
removal, channel topic, change to private, group DM to private channel,
posting restrictions, channel files, image gallery swipe, code block copy,
search operators (`from:`, `in:`, `before:`, `after:`, `on:`, `during:`,
`is:thread`, `has:pin`, `has:reaction`), recent searches, push skipped while
active on another device, and guests.
