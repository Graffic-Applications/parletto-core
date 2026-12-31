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

Status: all five above have shipped or are in review: previews (PCORE-976),
photo crop (PCORE-977), emoji aliases (PCORE-979), channel managers
(PCORE-980), display name (PCORE-981, with mentions by display name in
PCORE-982).

## Round 2

The next five, as of v0.1.51 (PCORE-986), ranked the same way. Same scope
as above, and SSO (PCORE-540), guests (PCORE-541) and the mobile store work
are left out too. None of them needs a new keyboard shortcut. Each outline is
sized for one session.

### 1. Search finds the words, not one exact string

- **Slack:** "Search in Slack": words match anywhere in a message, and
  "Add quotation marks to search for a specific phrase", "Add a dash in front
  of a specific word to omit results that contain it", plus `with:@person`
  and `is:saved`.
  <https://slack.com/help/articles/202528808-Search-in-Slack>
- **Outcome:** `deploy notes` finds "notes from the deploy", `"deploy notes"`
  finds only that phrase, and `deploy -staging` leaves out messages that
  mention staging.
- **Value:** search is used every day, and today a two-word search misses
  every message where the words aren't next to each other in that order.
- **Size:** medium. The query parser and the text scope; no schema change.
- **Proof:** `Message.matching_text` (`app/models/message.rb:362`) matches
  the whole remaining text as one `LIKE '%…%'` substring (and one FTS
  phrase), and `Message.search` passes it the text as a single string
  (`app/models/message.rb:497`). `Message::SearchQuery::TOKEN`
  (`app/models/message/search_query.rb:19`) knows only
  `in|from|before|after|on|during|is|has`; `is:` takes only `thread`
  (line 104), so there is no `with:`, no `is:saved` and no `-word`.
- **Where:** `Message::SearchQuery` splits the text into words, quoted
  phrases and `-` exclusions; `matching_text` ANDs one condition per word or
  phrase and adds `NOT LIKE` per exclusion (each word still goes through the
  trigram/FTS narrowing, which needs 3+ characters). Echo the parts in
  `filters_json` (`app/controllers/api/v1/message_search_controller.rb`)
  and highlight every word in
  `app/javascript/react/components/search/MessageSearch.tsx`.
- **Ticket outline:** parser and scope change with model tests for words in
  any order, phrases, exclusions and `%`/`_` escaping; run the search bench
  on SQLite and PostgreSQL. `with:` and `is:saved` can follow as a small
  second ticket.

### 2. Others see that you've paused notifications, and can notify anyway

- **Slack:** "Other people will see a snooze icon next to your name" and,
  "When sending a direct message (DM), they can override this setting to
  notify you about an urgent message once per day."
  <https://slack.com/help/articles/214908388-Pause-your-Slack-notifications>
- **Outcome:** a moon next to Ana's name in the DM header, her profile card
  and the @ list while her notifications are paused, and in a DM with her a
  "Notify anyway" link after you send, which pushes that one message once a
  day.
- **Value:** senders stop wondering why nobody answers, and urgent DMs still
  get through without everyone turning pause off.
- **Size:** medium. A paused flag in user payloads and one override path in
  the push job.
- **Proof:** `notifications_paused_until` is only ever sent about yourself:
  it appears in `user_json` in `app/controllers/api/v1/users_controller.rb:151`
  (the current user only), and on the client only in your own settings and
  sidebar (`useNotificationsPause.ts`, `OrganizationsSidebar.tsx`,
  `NotificationScheduleSection.tsx`). `grep -rEi "notify_anyway|notifyAnyway|override_dnd|urgent" app`
  finds nothing.
- **Where:** `User#notifications_paused_by_schedule?` and
  `#notifications_paused_until_active` (`app/models/user.rb:267`) feed a
  `notifications_paused` boolean in the user records of the presenters (not
  the time or the schedule); a `POST …/messages/:id/notify_anyway` on
  `Api::V1::MessagesController`, allowed in DMs for the message's author
  once per sender and recipient per day, enqueues `WebPushJob` skipping the
  pause check. The moon goes next to the presence dot in `UserPopover.tsx`
  and the DM header.
- **Ticket outline:** payload flag, endpoint with the daily limit, push job
  path, UI; tests for the limit, for non-DMs being refused, and that the
  schedule's own hours are not leaked.

### 3. Owners choose who can use @channel/@here and who can create channels

- **Slack:** "Owners can choose who can use @channel and @here."
  <https://slack.com/help/articles/115004855143-Manage-who-can-notify-a-channel-or-workspace>
  and "Create private channels" / "Create public channels" by role
  <https://slack.com/help/articles/115004988303-Adjust-channel-management-permissions>.
- **Outcome:** in Organization settings an owner sets "@channel and @here"
  and "Create channels" to Everyone or Owners only; a member who may not gets
  told so when they send or open New channel.
- **Value:** in a large organization one @channel wakes everyone, and
  channel sprawl is the first thing admins rein in.
- **Size:** small. Two organization columns, two checks, two settings rows.
- **Proof:** `organizations` has no permission columns
  (`db/schema.rb`: retention, welcome message, 2FA, join messages, link
  previews). `Api::V1::ChannelsController#create`
  (`app/controllers/api/v1/channels_controller.rb:251`) builds the channel
  for any member, and `MentionParserService::KEYWORD_PATTERN`
  (`app/services/mention_parser_service.rb:33`) honours @channel/@here from
  anyone who can post. `grep -rEil "who_can_create|channel_creation|at_channel|mention_everyone|can_broadcast" app`
  finds nothing.
- **Where:** two `organizations` columns, checks in `ChannelsController#create`
  and in `MessageCreationService` (refuse the message, as the posting
  restriction does at `app/services/message_creation_service.rb:27`), a
  `can_create_channels`/`can_broadcast` flag on the organization payload so
  `ChannelNewForm.tsx` and the @channel confirmation
  (`app/javascript/react/lib/utils/broadcastKeywords.ts`) can say so before
  sending, and the rows on `OrganizationSettingsDetailsPage.tsx`.
- **Ticket outline:** migration, the two checks with controller tests (bots
  follow the same rule), UI, and an `UPGRADING.md` note that both default to
  Everyone.

### 4. Owners set how long messages can be edited and who deletes their own

- **Slack:** "Workspace Owners and Admins can choose when to allow message
  editing: any time, never, or up to a certain timeframe", and owners choose
  which roles can delete their own messages.
  <https://slack.com/help/articles/115004868646-Manage-permissions-for-message-editing-and-deletion>
- **Outcome:** an owner picks Any time / Never / up to 1 minute … 1 week for
  editing, and whether members may delete their own messages; Edit and
  Delete disappear from the menu once they no longer apply.
- **Value:** teams that use channels as a record (decisions, support,
  on-call) need posted messages to stay as they were.
- **Size:** small. Two organization columns and the two services.
- **Proof:** `MessageEditService` (`app/services/message_edit_service.rb:16`)
  checks only authorship, and `MessageDeletionService`
  (`app/services/message_deletion_service.rb:15`) authorship or ownership;
  neither reads an organization setting, and
  `grep -rEi "edit_window|edit_time_limit|allow_message_deletion" app db/schema.rb`
  finds nothing.
- **Where:** the two services, a `can_edit`/`can_delete` per message in
  `app/presenters/message_presenter.rb` so the message menu, the E and
  Delete keys and Up-to-edit hide or refuse consistently, and the settings on
  `OrganizationSettingsDetailsPage.tsx`.
- **Ticket outline:** migration, services and presenter flags with tests at
  the boundary of the window, UI, bots included; owners keep deleting
  anything.

### 5. Custom profile fields

- **Slack:** "Workspace Owners and Admins can add custom profile fields for
  all members of their organization."
  <https://slack.com/help/articles/212281478-Customize-member-profiles>
- **Outcome:** an owner adds fields such as "Team", "Phone" or "Office";
  members fill them in under Profile, and they show on the profile card and
  the People page.
- **Value:** "who is on which team and how do I reach them" is answered in
  the app instead of a wiki; Slack imports have the fields.
- **Size:** medium. Two tables, an owner page, the profile form and card.
- **Proof:** `grep -rEil "profile_field|custom_field" app db/schema.rb`
  finds nothing; profiles have the fixed `title`, `pronouns`, `description`
  and status columns on `users` (`db/schema.rb`).
- **Where:** `profile_fields` (organization, label, position) and
  `profile_field_values` (field, user, value) models; an owner page next to
  `OrganizationSettingsEmojiPage.tsx`; the inputs in `UserSettingsForm.tsx`;
  the values on `UserPopover.tsx` and the People page; `SlackImport` can map
  Slack's `profile.fields` later.
- **Ticket outline:** models with an organization-scoped API, owner page,
  profile form and card, data export (`app/services/user_data_export.rb`);
  the Slack import mapping as a follow-up.

### Also missing, not ranked

Checked and missing, for a later round: alt text on images
(<https://slack.com/help/articles/4403914924435-Add-alt-text-to-images>;
`app/views/active_storage/blobs/_blob.html.erb` renders images with
`image_tag` and no `alt`, and the composer hides Trix's caption) and snippets
(<https://slack.com/help/articles/204145658-Create-or-paste-code-snippets-in-Slack>;
`grep -rli snippet app` only finds the away email's message excerpt).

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
active on another device, and guests. Since round 2: `has:link`, `has:file`
and `has:image`, email about missed mentions and DMs while away (the away
digest), notification schedule, 12/24-hour clock, compact message display,
emoticon conversion, quick reactions, default skin tone, link previews off
per person and per organization, message link unfurls, typing indicator,
mark all as read, Catch up, invite links, default channels, message
retention, required two-factor, join/leave messages off, and the welcome
message.
