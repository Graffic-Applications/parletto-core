import type { ThemePreference } from "../lib/utils/theme";

// =============================================================================
// Core Entity Types
// =============================================================================

// A member's custom status (PCORE-213). expires_at null means "don't clear".
export interface CustomStatus {
  emoji: string | null;
  text: string | null;
  expires_at: string | null;
}

export interface User {
  id: number;
  name: string;
  // Only on the current user and for organization owners (PCORE-257)
  email?: string;
  description?: string;
  photo_url?: string;
  show_link_previews?: boolean;
  // False hides the user from everyone's online dots (PCORE-201)
  presence_visible?: boolean;
  // Light, Dark or Match system (PCORE-232)
  theme?: ThemePreference;
  // IANA name for the popover's local time (PCORE-240), null until saved
  time_zone?: string | null;
  // Profile (PCORE-244), null when blank
  title?: string | null;
  pronouns?: string | null;
  // The Guest badge in the popover (PCORE-252)
  guest?: boolean;
  // Custom status (PCORE-213), null unless set and unexpired
  status_emoji?: string | null;
  status_text?: string | null;
  status_expires_at?: string | null;
  // Pause notifications (PCORE-220), null unless paused and unexpired
  notifications_paused_until?: string | null;
  // Words that notify the user like a mention (PCORE-253), lowercase
  notification_keywords?: string[];
  // A bot's user (PCORE-254), shown with a BOT badge on its messages
  bot?: boolean;
  // False when PARLETTO_SIGNUP=invite_only and the server would refuse a new organization.
  can_create_organization?: boolean;
  // Two-factor sign-in (PCORE-271), only on the current user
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
  // Members reopen it from the org menu (PCORE-259)
  has_welcome_message?: boolean;
  // Members must turn on two-factor sign-in to use it (PCORE-276)
  require_two_factor?: boolean;
  created_at: string;
  updated_at: string;
}

export interface Channel {
  id: number;
  name: string;
  // The channel's topic: optional plain text, at most 250 characters
  description?: string | null;
  kind: "public_channel" | "private_channel" | "direct_message";
  // Announcement channel (PCORE-248): only organization owners post, others
  // react and reply in threads
  only_owners_can_post?: boolean;
  organization_id: number;
  archived: boolean;
  archived_at?: string;
  deleted: boolean;
  deleted_at?: string;
  created_at: string;
  updated_at: string;
  // Starred by the current user: listed under Starred in the sidebar
  starred?: boolean;
  // The current user's own sidebar section it is listed under (PCORE-241)
  sidebar_section_id?: number | null;
  // Direct messages only: the other members, for their online dot
  dm_user_ids?: number[];
  members?: Array<{
    id: number;
    name: string;
    // Organization owners only (PCORE-257)
    email?: string;
  }>;
}

export interface Message {
  id: number;
  content: string;
  // Null for a message posted by an incoming webhook (PCORE-229)
  user_id: number | null;
  channel_id: number;
  thread_root_id?: number;
  // A reply also shown in the channel's timeline (PCORE-230)
  also_in_channel?: boolean;
  created_at: string;
  updated_at: string;
  user?: User | null;
  // The incoming webhook that posted it, shown with an APP badge (PCORE-229)
  app?: { name: string } | null;
  reactions?: Array<{
    emoji: string;
    users: Array<{ id: number; name: string }>;
  }>;
  reply_count?: number;
  thread_unread_count?: number;
  // The viewer's thread bell on a root message (PCORE-416): null when they
  // aren't in the thread, which the server counts as muted
  thread_participation_muted?: boolean | null;
  edited?: boolean;
  deleted?: boolean;
  deleted_at?: string;
  link_preview?: LinkPreview | null;
  poll?: Poll | null;
  forwarded?: ForwardedMessage | null;
}

// The card of a forwarded message (PCORE-222). The server only fills it in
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

// A message pinned in its channel (PCORE-128)
// A link in the bar under a channel's header (PCORE-246)
export interface ChannelBookmark {
  id: number;
  channel_id: number;
  title: string;
  url: string;
  position: number;
  created_at: string;
  created_by: { id: number; name: string };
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

// A message the current user saved for later (PCORE-206)
export interface SavedMessage {
  id: number;
  message_id: number;
  channel_id: number;
  thread_root_id: number | null;
  saved_at: string;
  channel: { id: number; name: string; kind: string };
  message: {
    id: number;
    excerpt: string;
    created_at: string;
    user: { id: number; name: string };
  };
}

// "Remind me about this" on a message (PCORE-217): a pending one in the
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

// A "Send later" message waiting to post (PCORE-219), private to its author
export interface ScheduledMessage {
  id: number;
  channel_id: number;
  organization_id: number;
  // The composer HTML it will post
  content: string;
  excerpt: string;
  send_at: string;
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
  image_url?: string | null;
  site_name?: string | null;
}

// =============================================================================
// Channel-related Types
// =============================================================================

// Per-channel notification level (PCORE-228)
export type NotificationLevel = "all" | "mentions" | "muted";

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
  // False while previewing a public channel the user hasn't joined (PCORE-258)
  is_member?: boolean;
  // Whether the current user may add members (see Channel#can_be_edited_by?)
  can_add_members?: boolean;
  // Same, minus the General channel, which keeps its name
  can_rename?: boolean;
  // Whether the current user may set the topic (same rule as adding members)
  can_edit_description?: boolean;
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

/** Owners show as admins; a guest sees only the channels they're added to (PCORE-252) */
export type OrganizationRole = "owner" | "member" | "guest";

export interface OrganizationMember {
  id: number;
  name: string;
  email: string;
  // Shown under the name (PCORE-244), null when blank
  title?: string | null;
  photo_url?: string;
  role: OrganizationRole;
  joined_at: string;
  // Sent to owners only (PCORE-288)
  two_factor_enabled?: boolean;
}

/** A named group of organization members, mentioned as @handle (PCORE-223) */
export interface UserGroup {
  id: number;
  handle: string;
  name: string;
  member_ids: number[];
  member_count: number;
}

/** A user's own group of channels and DMs in the sidebar (PCORE-241) */
export interface CustomSidebarSection {
  id: number;
  name: string;
  position: number;
  collapsed: boolean;
}

/** Posts plain text into one channel from a secret URL (PCORE-229) */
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

// Sends new messages of public channels to a URL (PCORE-272)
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

// A bot of the organization (PCORE-254). It posts through /api/v1 with its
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

// An organization's own emoji (PCORE-239), used as :name: in messages and
// as ":name:" in reactions. url is served to members of the organization only.
// A public channel in Organization settings → Default channels (PCORE-247).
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
  url: string | null;
  // Null for a guest who shares no channel with the uploader (PCORE-267)
  created_by: { id: number; name: string } | null;
  created_at: string;
}

// An entry of the organization audit log (PCORE-233). target.name is the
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
  // PCORE-293
  | "incoming_webhook_created"
  | "incoming_webhook_deleted"
  | "organization_exported"
  | "organization_imported"
  // PCORE-303
  | "audit_log_exported"
  // PCORE-308
  | "join_link_created"
  | "join_link_revoked"
  // PCORE-307
  | "channel_member_added"
  | "channel_member_removed"
  // PCORE-309
  | "message_deleted_by_owner"
  // PCORE-310
  | "channel_unarchived"
  | "member_invitation_rescinded"
  // PCORE-312
  | "organization_renamed"
  | "organization_icon_changed"
  // PCORE-314
  | "channel_updated";

export interface AuditEvent {
  id: number;
  action: AuditEventAction;
  actor: { id: number; name: string };
  target: { type: string; id: number; name: string | null } | null;
  metadata: {
    via?: "invitation" | "link";
    // member_invited and member_joined (PCORE-264)
    email?: string;
    role?: string;
    channels?: { name: string; private: boolean }[];
    account_deleted?: boolean;
    // Roles, or retention days with null for forever (PCORE-249)
    from?: string | number | null;
    to?: string | number | null;
    name?: string;
    private?: boolean;
    // welcome_message_changed: whether it was on before and after (PCORE-259)
    from_on?: boolean;
    to_on?: boolean;
    // Incoming webhooks: the channel they post into (PCORE-293)
    channel_name?: string | null;
    // audit_log_exported: data rows in the file and the filters set (PCORE-303)
    format?: string;
    rows?: number;
    filters?: { kind?: string; actor_id?: number };
    // Join links: the expiry chosen at creation, uses so far and the limit (PCORE-308)
    expires_in?: string;
    expires_at?: string | null;
    max_uses?: number | null;
    uses?: number;
    // Private channel membership (PCORE-307): channel_name is the channel,
    // self is someone leaving on their own
    user_name?: string;
    user_id?: number;
    self?: boolean;
    // message_deleted_by_owner: never the content; channel_name is null in
    // a direct message (PCORE-309)
    message_id?: number;
    channel_id?: number;
    author_id?: number | null;
    app_message?: boolean;
    thread_reply?: boolean;
    // organization_renamed uses from/to; organization_icon_changed says
    // whether the icon was removed, never the file (PCORE-312)
    removed?: boolean;
    // channel_updated: [old, new] for each setting that changed (PCORE-314)
    changes?: { name?: [string, string]; only_owners_can_post?: [boolean, boolean] };
  };
  created_at: string;
}

// Organization insights (PCORE-256), owners only: one window per period
export interface InsightsChannel {
  id: number;
  name: string;
  private: boolean;
  messages: number;
}

export interface InsightsWindow {
  days: number;
  active_members: number;
  messages: number;
  new_members: number;
  top_channels: InsightsChannel[];
}

export interface Insights {
  generated_at: string;
  member_count: number;
  windows: InsightsWindow[];
}

// A shareable invite link (PCORE-231). url is only in the create response:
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

// A channel the invite form offers for a guest invitation (PCORE-264)
export interface GuestChannelChoice {
  id: number;
  name: string;
  private: boolean;
}

export interface OrganizationInvitation {
  id: number;
  email: string;
  // A guest invitation joins only channel_names (PCORE-264)
  role: InvitationRole;
  channel_names: string[];
  invited_by_name: string;
  created_at: string;
  expires_at: string;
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
}
