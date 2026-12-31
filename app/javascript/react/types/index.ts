import type { ThemePreference } from "../lib/utils/theme";
import type { TimeFormatPreference } from "../lib/utils/timeFormat";
import type { SkinTone } from "../lib/utils/skinTone";
import type { MessageDisplay } from "../lib/utils/messageDisplay";
import type { NotificationScheduleHours } from "../lib/utils/notificationSchedule";

// =============================================================================
// Core Entity Types
// =============================================================================

// A member's custom status. expires_at null means "don't clear".
export interface CustomStatus {
  emoji: string | null;
  text: string | null;
  expires_at: string | null;
}

export interface User {
  id: number;
  name: string;
  // Only on the current user and for organization owners
  email?: string;
  description?: string;
  photo_url?: string;
  show_link_previews?: boolean;
  // False hides the user from everyone's online dots
  presence_visible?: boolean;
  // Email about unread DMs and mentions when away, only on the current user
  away_digest_enabled?: boolean;
  // False when the server has no SMTP, only on the current user
  mail_configured?: boolean;
  // Light, Dark or Match system
  theme?: ThemePreference;
  // 12-hour or 24-hour times; null is Auto (the device's locale)
  time_format?: TimeFormatPreference | null;
  // IANA name for the popover's local time, null until saved
  time_zone?: string | null;
  // Profile, null when blank
  title?: string | null;
  pronouns?: string | null;
  // The Guest badge in the popover
  guest?: boolean;
  // Custom status, null unless set and unexpired
  status_emoji?: string | null;
  status_text?: string | null;
  status_expires_at?: string | null;
  // Pause notifications, null unless paused and unexpired. The later of
  // the manual pause and the notification schedule's next window start.
  notifications_paused_until?: string | null;
  // Notification schedule: days a bitmask, Monday bit 0; minutes after
  // local midnight in time_zone, end before start running overnight
  notification_schedule_days?: number;
  notification_schedule_start_minute?: number;
  notification_schedule_end_minute?: number;
  // Custom: each day its own hours, Monday day 0; null uses the start and
  // end. Send [] to clear.
  notification_schedule_hours?: NotificationScheduleHours[] | null;
  // The pause above comes from the schedule, so Resume can't end it
  notifications_paused_by_schedule?: boolean;
  // When the current window ends and a schedule pause starts
  notification_schedule_closes_at?: string | null;
  // Words that notify the user like a mention, lowercase
  notification_keywords?: string[];
  // The skin tone emoji are picked and reacted in: a tone code or "neutral"
  skin_tone?: SkinTone;
  // A desktop/web tab plays a sound for a message that notifies; on unless false
  notification_sound?: boolean;
  // Notifications include the message's text; off, only who wrote and where
  notification_previews?: boolean;
  // Clean (avatars) or Compact (no avatars, the name inline); "clean" when unset
  message_display?: MessageDisplay;
  // The composer turns typed emoticons into emoji; on unless false
  convert_emoticons?: boolean;
  // The one-click reactions the user chose, before the recent ones; null
  // shows the most recent
  quick_reactions?: string[] | null;
  // Reacted with or picked last, newest first: the quick reactions
  recent_emoji?: string[];
  // A bot's user, shown with a BOT badge on its messages
  bot?: boolean;
  // False when PARLETTO_SIGNUP=invite_only and the server would refuse a new organization.
  can_create_organization?: boolean;
  // Two-factor sign-in, only on the current user
  two_factor_enabled?: boolean;
  recovery_codes_remaining?: number;
  created_at: string;
  updated_at: string;
}

export interface Organization {
  id: number;
  name: string;
  description?: string;
  icon_url?: string;
  member_count?: number;
  user_role?: OrganizationRole;
  // Members reopen it from the org menu
  has_welcome_message?: boolean;
  // Members must turn on two-factor sign-in to use it
  require_two_factor?: boolean;
  // Joining a channel posts "Bo joined #General" in it
  join_messages_enabled?: boolean;
  // Link previews under messages; off overrides each member's own setting
  link_previews_enabled?: boolean;
  // Sees Settings → Server health: the owner of the server's only
  // organization, or listed in PARLETTO_SERVER_ADMINS
  server_admin?: boolean;
  // A newer Parletto release than the server runs, server admins only;
  // the server asks GitHub at most once a day
  update_available?: UpdateAvailable | null;
  // A host's extra links in the settings sidebar, only those for the
  // user's role (Rails.configuration.x.organization_settings_links)
  settings_links?: OrganizationSettingsLink[];
  created_at: string;
  updated_at: string;
}

export interface UpdateAvailable {
  // "0.1.20"
  version: string;
  // The release on GitHub, with its notes
  release_url: string;
  // How to upgrade, on parletto.com
  upgrade_url: string;
}

export interface OrganizationSettingsLink {
  label: string;
  // The organization id already filled in
  path: string;
  // credit-card, settings, link or shield; anything else shows settings
  icon?: string | null;
  // Hidden in the iOS and Android apps
  web_only: boolean;
}

// A conversation's last message as the phone's DMs tab shows it: preview
// is its plain text (up to 120 characters, mentions as @name, files left
// out) and kind says what it carries when that is empty
export interface LastMessage {
  id: number;
  // null for an app message, which is nobody's own
  user_id: number | null;
  preview: string;
  created_at: string;
  kind: "text" | "photo" | "video" | "voice_clip" | "file" | "poll" | "forward";
}

export interface Channel {
  id: number;
  name: string;
  // The channel's topic: optional plain text, at most 250 characters
  description?: string | null;
  kind: "public_channel" | "private_channel" | "direct_message";
  // Announcement channel: only organization owners post, others
  // react and reply in threads
  only_owners_can_post?: boolean;
  // "Bo joined" and "Bo left" lines are posted in it (false hides them)
  join_leave_messages_enabled?: boolean;
  organization_id: number;
  archived: boolean;
  archived_at?: string;
  deleted: boolean;
  deleted_at?: string;
  created_at: string;
  updated_at: string;
  // When its last message was posted, for the sidebar's "By recent
  // activity" order; null before the first one
  last_message_at?: string | null;
  // A DM's last message, for the phone's DMs tab (PCORE-880); null
  // before the first one, absent outside the DM list
  last_message?: LastMessage | null;
  // Starred by the current user: listed under Starred in the sidebar
  starred?: boolean;
  // Muted by the current user: dimmed and listed last in its sidebar section
  muted?: boolean;
  // The current user's own sidebar section it is listed under
  sidebar_section_id?: number | null;
  // Direct messages only: the other members, for their online dot
  dm_user_ids?: number[];
  // The DM where Parletto sends its welcome: read-only, as nothing reads
  // replies. On a DM's own JSON and its sidebar entry.
  system_dm?: boolean;
  // A DM with yourself (notes to self), named "<Name> (you)"
  self_dm?: boolean;
  members?: Array<{
    id: number;
    name: string;
    // Organization owners only
    email?: string;
  }>;
}

export type MessageKind =
  | "message"
  | "system_join"
  | "system_leave"
  | "system_rename"
  | "system_description"
  | "system_archive"
  | "system_unarchive"
  | "system_remove"
  | "system_pin"
  | "system_private"
  | "system_converted";

// One face in a root's reply row (Message.thread_repliers)
export interface ThreadReplier {
  id: number;
  name: string;
  photo_url: string | null;
  bot: boolean;
}

export interface Message {
  id: number;
  // "system_join" for the "Bo joined #General" line posted when someone
  // joins a channel, and the other system_ kinds for leaving, being removed, renaming,
  // the description, archiving and pinning (isSystemMessage)
  kind?: MessageKind;
  content: string;
  // Null for a message posted by an incoming webhook
  user_id: number | null;
  channel_id: number;
  thread_root_id?: number;
  // A reply also shown in the channel's timeline
  also_in_channel?: boolean;
  created_at: string;
  updated_at: string;
  user?: User | null;
  // The incoming webhook that posted it, shown with an APP badge
  app?: { name: string } | null;
  // Every reactor's name; their photos come from messagesService.reactionUsers
  reactions?: Array<{
    emoji: string;
    users: Array<{ id: number; name: string }>;
  }>;
  reply_count?: number;
  // The viewer's replies not seen since they last opened the thread
  thread_unread_count?: number;
  // When the root's newest reply was posted, for its reply row
  last_reply_at?: string | null;
  // The faces before "N replies": who wrote its live replies, whoever
  // replied last first, at most three (people's reads only)
  repliers?: ThreadReplier[];
  // The viewer's thread bell on a root message: null when they
  // aren't in the thread, which the server counts as muted
  thread_participation_muted?: boolean | null;
  // Root messages, for people: whether the viewer follows the thread (wrote
  // in it, is mentioned in it or followed it by hand), PCORE-858
  following?: boolean;
  edited?: boolean;
  // When it was last edited; only set on edited messages
  edited_at?: string;
  deleted?: boolean;
  deleted_at?: string;
  link_preview?: LinkPreview | null;
  // Its author (or an owner) removed the preview; only sent when true
  link_preview_removed?: true;
  // Its first link when that is a link to a message: only the link, each
  // viewer fetches the card (MessageUnfurl) under their own access
  message_unfurl_url?: string | null;
  poll?: Poll | null;
  forwarded?: ForwardedMessage | null;
  // Buttons a bot posted under its message, and who chose which
  buttons?: MessageButton[] | null;
  button_choices?: ButtonChoice[];
}

export interface MessageButton {
  id: string;
  label: string;
  style: "primary" | "danger" | "default";
}

// One member's current choice, oldest first
export interface ButtonChoice {
  button_id: string;
  user: { id: number; name: string };
  clicked_at: string;
}

// The card of a forwarded message. The server only fills it in
// for viewers who can still read the original.
export type ForwardedMessage =
  | { available: false }
  | {
      available: true;
      id: number;
      channel_id: number;
      thread_root_id: number | null;
      channel: { id: number; name: string; kind: string };
      created_at: string;
      excerpt: string;
      user: { id: number; name: string };
    };

// The card of a link to a message, for the viewer: GET .../unfurl answers
// it only when they can read the message's channel, and a 404 otherwise
export type MessageUnfurl =
  | { id: number; channel_id: number; thread_root_id: number | null; deleted: true }
  | {
      id: number;
      channel_id: number;
      thread_root_id: number | null;
      deleted: false;
      channel: { id: number; name: string; kind: string };
      created_at: string;
      excerpt: string;
      file_count: number;
      user: { id: number | null; name: string; photo_url: string | null };
    };

// A message pinned in its channel
// A link in the bar under a channel's header
export interface ChannelBookmark {
  id: number;
  channel_id: number;
  title: string;
  url: string;
  position: number;
  created_at: string;
  created_by: { id: number; name: string };
}

// A document under the channel's Docs tab. body only when one is opened.
export interface ChannelDocument {
  id: number;
  channel_id: number;
  title: string;
  version: number;
  created_by: { id: number; name: string } | null;
  last_edited_by: { id: number; name: string } | null;
  created_at: string;
  updated_at: string;
  // Whoever made it, the channel's creator and owners
  can_delete: boolean;
  // Rendered HTML, sanitized by the server; "" when empty
  body?: string;
}

// A comment in a document's comment thread
export interface DocumentComment {
  id: number;
  body: string;
  author: { id: number; name: string } | null;
  created_at: string;
  // Its author, the channel's creator and owners
  can_delete: boolean;
}

// Comments anchored to a stretch of a document's text. The offsets count
// UTF-16 code units in the textContent of the document's body as the API
// hands it out; anchored is false once the quoted text was changed or
// deleted.
export interface DocumentCommentThread {
  id: number;
  document_id: number;
  quoted_text: string;
  start_offset: number;
  end_offset: number;
  anchored: boolean;
  resolved: boolean;
  resolved_at: string | null;
  resolved_by: { id: number; name: string } | null;
  author: { id: number; name: string } | null;
  created_at: string;
  comments: DocumentComment[];
}

// One save in a document's history; body only when one is opened
export interface ChannelDocumentRevision {
  id: number;
  version: number;
  created_at: string;
  editor: { id: number; name: string } | null;
  body?: string;
}

export interface Pin {
  id: number;
  message_id: number;
  channel_id: number;
  thread_root_id: number | null;
  pinned_at: string;
  pinned_by: { id: number; name: string };
  message: {
    id: number;
    excerpt: string;
    created_at: string;
    user: { id: number; name: string };
  };
}

// Someone the current user blocked (GET /api/v1/blocks)
export interface BlockedUser {
  user_id: number;
  name: string;
  blocked_at: string;
}

// A report of a message or a person, as the organization's owners see it
export interface ContentReport {
  id: number;
  status: "open" | "resolved";
  reason: string | null;
  created_at: string;
  resolved_at: string | null;
  resolved_by: { id: number; name: string } | null;
  reporter: { id: number; name: string };
  // role is null once they have left or been removed
  reported_user: { id: number; name: string; role: string | null };
  // Null for a report of a person
  message: {
    id: number;
    channel_id: number;
    thread_root_id: number | null;
    // Null for a DM
    channel_name: string | null;
    channel_kind: "public_channel" | "private_channel" | "dm";
    excerpt: string;
    created_at: string;
    deleted: boolean;
  } | null;
}

// A message the current user saved for later
export interface SavedMessage {
  id: number;
  message_id: number;
  channel_id: number;
  thread_root_id: number | null;
  saved_at: string;
  // Checked off on the Saved page's Completed tab; null while in progress
  completed_at: string | null;
  channel: { id: number; name: string; kind: string };
  message: {
    id: number;
    excerpt: string;
    created_at: string;
    user: { id: number; name: string };
  };
}

// "Remind me about this" on a message: a pending one in the
// Reminders list, or a delivered one in its "message_reminder" notification
export interface MessageReminder {
  id: number;
  message_id: number;
  channel_id: number;
  thread_root_id: number | null;
  organization_id: number;
  remind_at: string;
  channel: { id: number; name: string; kind: string };
  message: {
    id: number;
    excerpt: string;
    created_at: string;
    user: { id: number; name: string };
  };
}

// A "Send later" message waiting to post, private to its author
export interface ScheduledMessage {
  id: number;
  channel_id: number;
  organization_id: number;
  // The composer HTML it will post
  content: string;
  excerpt: string;
  send_at: string;
  // A reply in this thread, also sent to the channel if also_in_channel
  thread_root_id: number | null;
  also_in_channel: boolean;
  // Where it will post; only in the organization's list (PCORE-810)
  channel?: { id: number; name: string; kind: string };
}

export interface PollOption {
  id: number;
  text: string;
  votes_count: number;
}

export interface Poll {
  id: number;
  message_id: number;
  question: string;
  options: PollOption[];
  total_votes: number;
  my_option_id: number | null;
  // Set when the poll was created with a duration (ISO 8601)
  closes_at?: string | null;
  closed?: boolean;
}

// Compact preview of the first link in a message, unfurled server-side.
export interface LinkPreview {
  url: string;
  title?: string | null;
  description?: string | null;
  // The page's own image, on its host: never loaded by the browser
  image_url?: string | null;
  // Same-origin thumbnail of that image, re-hosted by the server
  thumbnail_url?: string | null;
  site_name?: string | null;
}

// =============================================================================
// Channel-related Types
// =============================================================================

// Per-channel notification level. "muted" is the Mute switch: no badge,
// only mentions notify; "nothing" still counts unread but notifies of nothing.
export type NotificationLevel = "all" | "mentions" | "nothing" | "muted";

export interface ChannelMembership {
  id: number;
  channel_id: number;
  user_id: number;
  muted: boolean;
  notification_level?: NotificationLevel;
  last_read_at?: string;
}

export interface ChannelWithMembership extends Channel {
  membership?: ChannelMembership;
  // False while previewing a public channel the user hasn't joined
  is_member?: boolean;
  // Whether the current user may add members (see Channel#can_be_edited_by?)
  can_add_members?: boolean;
  // Same, minus the General channel, which keeps its name
  can_rename?: boolean;
  // Whether the current user may set the topic (same rule as adding members)
  can_edit_description?: boolean;
  // Whether the current user may turn join and leave lines off or on:
  // owners and its creator (Channel#join_leave_messages_editable_by?)
  can_set_join_leave_messages?: boolean;
  // Whether the current user may change it to a private channel: owners,
  // for an active public channel other than General or a default one
  can_make_private?: boolean;
  // Whether the current user may convert this group DM to a private
  // channel: anyone in it but a guest, with three or more people in it
  // and no bot (Channel#convert_to_channel_error)
  can_convert_to_channel?: boolean;
  // Whether the current user may remove others from it: organization
  // owners and its managers, never in General or a DM
  // (Channel#members_removable_by?)
  can_remove_members?: boolean;
  // Whether the current user may turn "Only owners can post" on or off:
  // organization owners and its managers
  // (Channel#posting_restriction_editable_by?)
  can_set_posting_restriction?: boolean;
  // Whether the current user may make members channel managers or remove
  // them: organization owners and its managers (PCORE-980)
  can_edit_managers?: boolean;
  // GET /api/v1/channels/:id only, the About tab's "Managed by": Slack's
  // Channel Managers, with the creator's rights in it (PCORE-980)
  managers?: { id: number; name: string }[];
  // GET /api/v1/channels/:id only, for the channel intro: who created it
  // (null when no creator is recorded) and whether it is General
  created_by?: { id: number; name: string } | null;
  general?: boolean;
  // GET /api/v1/channels/:id only, for the channel details: everyone in it
  member_count?: number;
  last_read_at?: string;
  unread_count?: number;
}

// =============================================================================
// Organization-related Types
// =============================================================================

export interface OrganizationMembership {
  id: number;
  organization_id: number;
  user_id: number;
  role: "owner" | "member";
  created_at: string;
}

/** Owners show as admins; a guest sees only the channels they're added to */
export type OrganizationRole = "owner" | "member" | "guest";

export interface OrganizationMember {
  id: number;
  name: string;
  email: string;
  // Shown under the name, null when blank
  title?: string | null;
  photo_url?: string;
  role: OrganizationRole;
  joined_at: string;
  // Sent to owners only
  two_factor_enabled?: boolean;
}

/** A named group of organization members, mentioned as @handle */
export interface UserGroup {
  id: number;
  handle: string;
  name: string;
  member_ids: number[];
  member_count: number;
}

/** A user's own group of channels and DMs in the sidebar */
export interface CustomSidebarSection {
  id: number;
  name: string;
  position: number;
  collapsed: boolean;
}

/** Posts plain text into one channel from a secret URL */
export interface IncomingWebhook {
  id: number;
  name: string;
  channel: { id: number; name: string };
  created_by: { id: number; name: string };
  created_at: string;
  last_used_at: string | null;
  // Only in the create response: the token isn't stored
  url?: string;
}

// Sends new messages of public channels to a URL
export interface OutgoingWebhook {
  id: number;
  name: string;
  url: string;
  channels: Array<{ id: number; name: string }>;
  // Empty: every message is sent; otherwise only those starting with one
  trigger_words: string[];
  created_by: { id: number; name: string };
  created_at: string;
  last_status: number | null;
  last_delivered_at: string | null;
  last_error: string | null;
  last_error_at: string | null;
  consecutive_failures: number;
  // Set after repeated failures, until an owner enables it again
  disabled_at: string | null;
  // Only in the create response
  token?: string;
}

// A bot of the organization. It posts through /api/v1 with its
// token, as its own user (user_id), in the channels it was added to.
export interface Bot {
  id: number;
  name: string;
  user_id: number;
  // The token's first characters, to tell tokens apart
  token_prefix: string;
  photo_url: string | null;
  channels: Array<{ id: number; name: string }>;
  created_by: { id: number; name: string };
  created_at: string;
  last_used_at: string | null;
  // Only in the create response: the token isn't stored
  token?: string;
}

// An organization's own emoji, used as :name: in messages and
// as ":name:" in reactions. url is served to members of the organization only.
// A public channel in Organization settings → Default channels.
// General is always joined, so it is default and can't be changed.
export interface DefaultChannel {
  id: number;
  name: string;
  description: string | null;
  general: boolean;
  default: boolean;
}

export interface CustomEmoji {
  id: number;
  name: string;
  // An alias of a custom emoji has that emoji's image
  url: string | null;
  // What an alias names: a standard emoji ("👍") or ":name:" of a custom
  // one; null for an emoji with an image
  alias_for?: string | null;
  // Null for a guest who shares no channel with the uploader
  created_by: { id: number; name: string } | null;
  created_at: string;
}

// An entry of the organization audit log. target.name is the
// user's current name ("Deleted user" once anonymized) or the channel's name
// at the time of the event.
export type AuditEventAction =
  | "member_joined"
  | "member_invited"
  | "member_left"
  | "member_removed"
  | "member_role_changed"
  | "channel_created"
  | "channel_archived"
  | "channel_deleted"
  | "message_retention_changed"
  | "bot_created"
  | "bot_revoked"
  | "outgoing_webhook_created"
  | "outgoing_webhook_deleted"
  | "welcome_message_changed"
  | "two_factor_required"
  | "two_factor_requirement_removed"
  | "two_factor_enabled"
  | "two_factor_disabled"
  | "password_changed"
  | "incoming_webhook_created"
  | "incoming_webhook_deleted"
  | "organization_exported"
  | "organization_imported"
  | "audit_log_exported"
  | "join_link_created"
  | "join_link_revoked"
  | "channel_member_added"
  | "channel_member_removed"
  | "message_deleted_by_owner"
  | "channel_unarchived"
  | "member_invitation_rescinded"
  | "member_invitation_declined"
  | "organization_renamed"
  | "organization_icon_changed"
  | "channel_updated"
  | "channel_converted";

export interface AuditEvent {
  id: number;
  action: AuditEventAction;
  actor: { id: number; name: string };
  target: { type: string; id: number; name: string | null } | null;
  metadata: {
    via?: "invitation" | "link";
    // member_invited and member_joined
    email?: string;
    role?: string;
    channels?: { name: string; private: boolean }[];
    account_deleted?: boolean;
    // Roles, or retention days with null for forever
    from?: string | number | null;
    to?: string | number | null;
    name?: string;
    private?: boolean;
    // welcome_message_changed: whether it was on before and after
    from_on?: boolean;
    to_on?: boolean;
    // Incoming webhooks: the channel they post into
    channel_name?: string | null;
    // audit_log_exported: data rows in the file and the filters set
    format?: string;
    rows?: number;
    filters?: { kind?: string; actor_id?: number };
    // Join links: the expiry chosen at creation, uses so far and the limit
    expires_in?: string;
    expires_at?: string | null;
    max_uses?: number | null;
    uses?: number;
    // Private channel membership: channel_name is the channel,
    // self is someone leaving on their own
    user_name?: string;
    user_id?: number;
    self?: boolean;
    // message_deleted_by_owner: never the content; channel_name is null in
    // a direct message
    message_id?: number;
    channel_id?: number;
    author_id?: number | null;
    app_message?: boolean;
    thread_reply?: boolean;
    // organization_renamed uses from/to; organization_icon_changed says
    // whether the icon was removed, never the file
    removed?: boolean;
    // channel_updated: [old, new] for each setting that changed
    changes?: {
      name?: [string, string];
      only_owners_can_post?: [boolean, boolean];
      join_leave_messages_enabled?: [boolean, boolean];
      // Made private: ["public_channel", "private_channel"]
      kind?: [string, string];
    };
  };
  created_at: string;
}

// Organization settings → Analytics, owners only: counts, never content.
// Windows are keyed by days ("1", "7", "30"); dates are UTC days
export interface AnalyticsChannel {
  id: number;
  name: string;
  private: boolean;
  messages: number;
}

export interface AnalyticsDay {
  date: string;
  public: number;
  private: number;
  dms: number;
}

export interface OrganizationAnalytics {
  generated_at: string;
  days: number;
  members: {
    total: number;
    active: Record<string, number>;
    new: Record<string, number>;
  };
  messages_per_day: AnalyticsDay[];
  top_channels: AnalyticsChannel[];
  files: { shared: number; shared_recent: number; bytes: number };
}

// Settings → Server health: parletto:doctor's checks, server admins only
export type ServerHealthStatus = "ok" | "warn" | "fail";

export interface ServerHealthCheck {
  status: ServerHealthStatus;
  name: string;
  message: string;
  // Where to read how to fix it, or null
  docs_url: string | null;
}

export interface ServerHealth {
  version: string;
  revision: string | null;
  checked_at: string;
  checks: ServerHealthCheck[];
}

// What someone sent with "Send feedback"; server admins list them
export interface FeedbackItem {
  id: number;
  body: string;
  page_url: string | null;
  app_version: string | null;
  revision: string | null;
  user_agent: string | null;
  user: { id: number; name: string; email: string };
  // The organization they had open, or null
  organization: { id: number; name: string } | null;
  created_at: string;
}

export interface FeedbackPage {
  feedback: FeedbackItem[];
  page: number;
  per_page: number;
  has_more: boolean;
}

// A shareable invite link. url is only in the create response:
// the server keeps a digest of the token, not the token.
export interface JoinLink {
  id: number;
  status: "active" | "expired" | "used_up" | "revoked";
  expires_at: string | null;
  max_uses: number | null;
  uses_count: number;
  created_by_name: string;
  created_at: string;
  url?: string;
}

export type JoinLinkExpiry = "1_day" | "7_days" | "30_days" | "never";

export type InvitationRole = "member" | "guest";

// A channel the invite form offers for a guest invitation
export interface GuestChannelChoice {
  id: number;
  name: string;
  private: boolean;
}

export interface OrganizationInvitation {
  id: number;
  email: string;
  // A guest invitation joins only channel_names
  role: InvitationRole;
  channel_names: string[];
  invited_by_name: string;
  created_at: string;
  expires_at: string;
  // Whether the invitation email went out; null for invitations made before
  // this was recorded
  emailed?: boolean | null;
  // Only sent to owners, and only when email is not configured
  signup_url?: string;
}

// =============================================================================
// API Response Types
// =============================================================================

export interface MessagesResponse {
  success: true;
  html?: string;
  messages?: Message[];
  has_more: boolean;
  oldest_id?: number;
  // Only for an around= request
  has_newer?: boolean;
  target_id?: number;
  target_thread_root_id?: number | null;
  // The server's time before its read; changed_since of a later catch-up
  synced_at?: string;
  // Only for an after_id request with changed_since: loaded messages edited
  // or deleted since
  changed?: Message[];
  changed_has_more?: boolean;
}

export interface ThreadResponse {
  success: true;
  root_message: Message;
  // Oldest first; has_more says older replies remain before oldest_id, or
  // with after_id, newer ones after newest_id
  replies: Message[];
  has_more: boolean;
  oldest_id: number | null;
  newest_id?: number | null;
  // A page read (not after_id): how many replies before oldest_id aren't
  // deleted, 0 without has_more
  older_reply_count?: number;
  // A page read (not after_id): the oldest reply from someone else since
  // the viewer last opened the thread, read before the panel marks it
  // read, where the "New" divider goes. null without new replies.
  first_new_reply_id?: number | null;
  // As in MessagesResponse: the server's time before its read, and for an
  // after_id request with changed_since the loaded replies edited or
  // deleted since (deleted ones included)
  synced_at?: string;
  changed?: Message[];
  changed_has_more?: boolean;
}

// Who reacted with one emoji, in the order they reacted (PCORE-719)
export interface ReactionUsers {
  emoji: string;
  users: Array<{ id: number; name: string; photo_url: string | null }>;
}
