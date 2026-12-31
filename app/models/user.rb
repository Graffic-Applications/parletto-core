class User < ApplicationRecord
  include TwoFactorAuthentication

  has_secure_password

  # Never serialized, whatever as_json/to_json is asked for: a controller that
  # renders a User whole (or with only: naming one of these) still can't send
  # the password hash or the two-factor secrets to a browser.
  SECRET_ATTRIBUTES = %w[password_digest otp_secret otp_recovery_code_digests otp_last_used_at].freeze

  def serializable_hash(options = nil)
    super.except(*SECRET_ATTRIBUTES)
  end

  # The token is signed, not encrypted, so its payload is readable. Embed the
  # bcrypt salt rather than password_digest: it still changes with every new
  # password (invalidating old links) but carries no crackable hash.
  generates_token_for :password_reset, expires_in: 15.minutes do
    password_salt
  end

  # Use r2_user_photos service if configured, otherwise use default service
  # Check if the service is properly configured before using it
  if defined?(Rails) && Rails.application.credentials.dig(:r2_user_photos, :bucket).present?
    has_one_attached :photo, service: :r2_user_photos
  else
    has_one_attached :photo
  end

  has_many :sessions, dependent: :destroy
  has_many :messages, dependent: :destroy
  has_many :channel_memberships, dependent: :destroy
  has_many :channels, through: :channel_memberships
  has_many :organization_memberships, dependent: :destroy
  has_many :organizations, through: :organization_memberships
  belongs_to :last_organization, class_name: "Organization", optional: true
  has_many :sent_invitations, class_name: "OrganizationInvitation", foreign_key: "invited_by_id", dependent: :destroy
  has_many :mentions, dependent: :destroy
  has_many :pins, foreign_key: :pinned_by_id, dependent: :destroy
  has_many :created_channel_bookmarks, class_name: "ChannelBookmark", foreign_key: :created_by_id, dependent: :destroy
  # Documents they made or saved, and their revisions, keep their text
  has_many :created_channel_documents, class_name: "ChannelDocument", foreign_key: :created_by_id, dependent: :nullify
  has_many :edited_channel_documents, class_name: "ChannelDocument", foreign_key: :last_edited_by_id, dependent: :nullify
  has_many :document_comment_threads, foreign_key: :author_id, dependent: :nullify
  has_many :resolved_document_comment_threads, class_name: "DocumentCommentThread", foreign_key: :resolved_by_id,
    dependent: :nullify
  has_many :document_comments, foreign_key: :author_id, dependent: :nullify
  has_many :channel_document_revisions, foreign_key: :editor_id, dependent: :nullify
  has_many :saved_messages, dependent: :destroy
  has_many :message_reminders, dependent: :destroy
  has_many :scheduled_messages, dependent: :destroy
  # Unsent composer text, synced to their other devices (Draft)
  has_many :drafts, dependent: :delete_all
  has_many :user_group_memberships, dependent: :delete_all
  has_many :sidebar_sections, dependent: :destroy
  # Words that notify them like a mention
  has_many :notification_keywords, dependent: :delete_all
  # Browsers subscribed to Web Push
  has_many :push_subscriptions, dependent: :delete_all
  # The iOS and Android apps opted in to native push
  has_many :native_push_devices, dependent: :delete_all
  # The notification inbox: invitations to other organizations
  has_many :user_notifications, dependent: :delete_all
  # Audit log entries this user made; kept when the account is anonymized
  has_many :audit_events, foreign_key: :actor_id, dependent: :delete_all
  # What they sent with "Send feedback"
  has_many :feedback_items, dependent: :delete_all
  # "Block user": the people this user blocked, and those who blocked them
  has_many :user_blocks, foreign_key: :blocker_id, dependent: :delete_all
  has_many :blocked_by_blocks, class_name: "UserBlock", foreign_key: :blocked_id, dependent: :delete_all
  # "Report message" and "Report user", sent and received
  has_many :sent_content_reports, class_name: "ContentReport", foreign_key: :reporter_id, dependent: :delete_all
  has_many :content_reports_about, class_name: "ContentReport", foreign_key: :reported_user_id, dependent: :delete_all
  has_many :resolved_content_reports, class_name: "ContentReport", foreign_key: :resolved_by_id, dependent: :nullify
  # Reactions this user added to or removed from bots' messages
  has_many :reaction_events, dependent: :delete_all
  has_many :created_incoming_webhooks, class_name: "IncomingWebhook", foreign_key: :created_by_id, dependent: :destroy
  has_many :created_outgoing_webhooks, class_name: "OutgoingWebhook", foreign_key: :created_by_id, dependent: :destroy
  # Bots post as their own user, so they stay when their creator
  # deletes their account
  has_many :created_bots, class_name: "Bot", foreign_key: :created_by_id, dependent: :destroy
  has_many :messages_mentioned_in, through: :mentions, source: :message

  validates :name, presence: true, length: { minimum: 2, maximum: 50 }
  validates :email, presence: true, uniqueness: true, format: { with: URI::MailTo::EMAIL_REGEXP }
  validates :password, presence: true, on: :create
  # A password reset has to set one: a blank password is ignored on update.
  validates :password, presence: true, on: :password_reset
  validates :password_confirmation, presence: true, on: :create

  # Every new password, whatever the path. password is only set
  # when it changes, so existing users with shorter ones are left alone.
  PASSWORD_MIN_LENGTH = 8
  PASSWORD_REQUIREMENT = "must be at least #{PASSWORD_MIN_LENGTH} characters and not a commonly used password".freeze
  COMMON_PASSWORDS = Rails.root.join("config/common_passwords.txt").readlines(chomp: true)
    .map { |line| line.strip.downcase }.reject { |line| line.empty? || line.start_with?("#") }.to_set.freeze
  validate :password_strong_enough, if: -> { password.present? }

  # Custom status: one emoji and a short text, cleared when
  # status_expires_at passes. Nothing clears the columns; readers go through
  # custom_status, which ignores an expired one.
  STATUS_TEXT_MAX = 100
  validates :status_text, length: { maximum: STATUS_TEXT_MAX }
  # Room for ZWJ sequences and skin tones, but not a second sentence
  validates :status_emoji, length: { maximum: 32 }
  normalizes :status_emoji, :status_text, with: ->(value) { value.strip.presence }

  normalizes :email, with: ->(e) { e.strip.downcase }

  # Light, Dark or Match system. The React layout puts the
  # "dark" class on <html> before first paint.
  THEMES = %w[light dark system].freeze
  validates :theme, inclusion: { in: THEMES }
  # "Include a preview of the message in each notification" (PCORE-976)
  validates :notification_previews, inclusion: { in: [ true, false ], message: "must be on or off" }

  # Times in the app: "12h" (3:45 PM) or "24h" (15:45). Nil is Auto,
  # whatever the device's locale uses.
  TIME_FORMATS = %w[12h 24h].freeze
  normalizes :time_format, with: ->(value) { value.strip.presence }
  validates :time_format, inclusion: { in: TIME_FORMATS, message: "must be 12-hour or 24-hour" }, allow_nil: true

  # The skin tone every emoji picker and the quick reactions use, as
  # emoji-picker-react names them: light to dark. Nil is the default yellow,
  # which the API calls "neutral".
  SKIN_TONE_NEUTRAL = "neutral".freeze
  SKIN_TONES = %w[1f3fb 1f3fc 1f3fd 1f3fe 1f3ff].freeze
  normalizes :skin_tone, with: ->(value) { value.strip.downcase.presence&.then { |v| v == SKIN_TONE_NEUTRAL ? nil : v } }
  validates :skin_tone, inclusion: { in: SKIN_TONES, message: "is not a skin tone" }, allow_nil: true

  # Messages in Clean (avatars, the name above the text, as before) or
  # Compact (no avatars, the name inline before the text), as Slack offers.
  # Nil is Clean.
  MESSAGE_DISPLAYS = %w[clean compact].freeze
  MESSAGE_DISPLAY_DEFAULT = "clean".freeze
  normalizes :message_display, with: ->(value) { value.strip.downcase.presence }
  validates :message_display, inclusion: { in: MESSAGE_DISPLAYS, message: "must be clean or compact" }, allow_nil: true

  # Local time in the user popover: an IANA name, as the
  # browser's Intl reports it ("Europe/Berlin", "Asia/Calcutta"). Null until
  # the browser saves one; the popover then shows nothing.
  TIME_ZONES = TZInfo::Timezone.all_identifiers.to_set.freeze
  normalizes :time_zone, with: ->(value) { value.strip.presence }
  validates :time_zone, inclusion: { in: TIME_ZONES, message: "is not a known time zone" }, allow_nil: true

  # Title ("Backend engineer") and pronouns, shown in the user
  # popover and the members list. Blank is stored as nil and shows nothing.
  TITLE_MAX = 80
  PRONOUNS_MAX = 30
  normalizes :title, :pronouns, with: ->(value) { value.strip.presence }
  validates :title, length: { maximum: TITLE_MAX }
  validates :pronouns, length: { maximum: PRONOUNS_MAX }

  # Slack's display name (PCORE-981): shown next to the user's messages, in
  # DM names and the member list instead of the full name, which the
  # popover and search still show. Blank is stored as nil: the full name.
  DISPLAY_NAME_MAX = 50
  normalizes :display_name, with: ->(value) { value.squish.presence }
  validates :display_name, length: { maximum: DISPLAY_NAME_MAX }

  # Notification schedule, as in Slack: pushes and the away email
  # only inside a weekly window, in the user's time zone (UTC until one is
  # saved; organizations have none). The days are a bitmask, Monday bit 0 to
  # Sunday bit 6; the minutes count from local midnight, so the wall clock
  # holds across DST. A window ending before it starts runs overnight and
  # belongs to the day it starts on: on weekdays only, Friday 22:00–08:00
  # still allows Saturday 07:00. The defaults are every day, all day.
  # Custom gives each day its own hours: notification_schedule_hours,
  # [{ "day", "start_minute", "end_minute" }], overrides the start and end
  # for the days it lists.
  SCHEDULE_EVERY_DAY = 0b1111111
  SCHEDULE_WEEKDAYS = 0b0011111
  MINUTES_PER_DAY = 1440
  validates :notification_schedule_days, numericality: { only_integer: true, in: 1..SCHEDULE_EVERY_DAY, message: "must include at least one day" }
  validates :notification_schedule_start_minute, numericality: { only_integer: true, in: 0...MINUTES_PER_DAY }
  validates :notification_schedule_end_minute, numericality: { only_integer: true, in: 1..MINUTES_PER_DAY }
  validate :notification_schedule_window_not_empty
  validate :notification_schedule_hours_valid

  NOTIFICATIONS_PAUSED_ATTRIBUTES = %w[notifications_paused_until notification_schedule_days
    notification_schedule_start_minute notification_schedule_end_minute notification_schedule_hours time_zone].freeze
  after_update_commit :broadcast_notifications_paused, if: -> { saved_changes.keys.intersect?(NOTIFICATIONS_PAUSED_ATTRIBUTES) }

  after_update_commit :broadcast_presence_visibility, if: :saved_change_to_presence_visible?
  after_update_commit :broadcast_custom_status, if: -> { saved_change_to_status_emoji? || saved_change_to_status_text? || saved_change_to_status_expires_at? }

  DELETED_NAME = "Deleted user".freeze

  # Raised by anonymize! when the user is the only owner of an organization
  # that still has other members.
  class SoleOwnerError < StandardError
    def initialize(organizations)
      super("You're the only owner of #{organizations.map(&:name).to_sentence}, which still #{organizations.one? ? "has" : "have"} other members. " \
            "Make another member an owner or remove the other members first, then delete your account.")
    end
  end

  scope :active, -> { where(deleted_at: nil) }

  # Login only finds people who haven't deleted their account. A bot's user
  # never logs in: bots use their token.
  def self.authenticate_by(attributes)
    user = super
    user unless user.nil? || user.deleted? || user.bot?
  end

  def deleted?
    deleted_at.present?
  end

  # The name next to their messages: the display name, or the full name
  def shown_name
    display_name.presence || name
  end

  # { emoji:, text:, expires_at: }, or nil when there is none or it expired
  def custom_status
    return if status_emoji.blank? && status_text.blank?
    return if status_expires_at&.past?

    { emoji: status_emoji, text: status_text, expires_at: status_expires_at&.iso8601 }
  end

  # The emoji reacted with or picked last, newest first: the quick reactions
  # on every device. Only the emoji itself ("👍" or ":name:"), never text.
  RECENT_EMOJI_MAX = 20
  RECENT_EMOJI_LENGTH_MAX = 64

  # One-click reactions the user chose (PCORE-866), as Slack's "Show my
  # custom set": the hover bar's and the long-press sheet's first slots,
  # "👍" or ":name:", recent emoji filling the rest. Nil is "Most recent".
  # A JSON array in a string column.
  QUICK_REACTIONS_MAX = 8
  serialize :quick_reactions, coder: JSON
  validate :quick_reactions_is_a_list_of_emoji

  def record_recent_emoji!(emoji)
    return false unless emoji.is_a?(String)

    emoji = emoji.strip
    return false if emoji.empty? || emoji.length > RECENT_EMOJI_LENGTH_MAX

    # Read under the lock, so two devices reacting at once both count
    with_lock do
      list = Array(recent_emoji).grep(String)
      next if list.first == emoji

      update_column(:recent_emoji, ([ emoji ] + (list - [ emoji ])).first(RECENT_EMOJI_MAX))
    end
    true
  end

  # The away email (AwayDigestJob) needs to know when someone was last here: a
  # request or a PresenceChannel heartbeat, from any tab, visible or not.
  # Throttled to one write per ACTIVITY_THROTTLE, well inside the away window.
  ACTIVITY_THROTTLE = 5.minutes

  def touch_last_active!
    return if last_active_at && last_active_at > ACTIVITY_THROTTLE.ago

    update_column(:last_active_at, Time.current)
  end

  # The away email's unsubscribe link: signed, no login needed, and
  # never expires, since it has to work from an old email too
  def away_digest_unsubscribe_token
    signed_id(purpose: :away_digest_unsubscribe)
  end

  def self.find_by_away_digest_unsubscribe_token(token)
    find_signed(token, purpose: :away_digest_unsubscribe)
  end

  # Pause notifications: no browser notifications, pushes or away email
  # until this time. The later of the manual pause and, when that falls
  # outside the notification schedule, the window's next start; nil when
  # neither holds them back at +now+. Like custom_status, nothing clears the
  # column; a past time reads as nil.
  def notifications_paused_until_active(now = Time.current)
    manual = notifications_paused_until if notifications_paused_until && notifications_paused_until > now
    from = manual || now
    return manual if notifications_allowed_at?(from)

    next_notification_window_start(from)
  end

  # Paused by the schedule rather than by hand, so Resume can't end it
  def notifications_paused_by_schedule?(now = Time.current)
    paused_until = notifications_paused_until_active(now)
    paused_until.present? && paused_until != notifications_paused_until
  end

  # Whether +time+ falls inside the notification schedule. The manual pause
  # is notifications_paused_until_active's.
  def notifications_allowed_at?(time = Time.current)
    return true if notification_schedule_always?

    local = time.in_time_zone(notification_time_zone)
    minute = local.hour * 60 + local.min
    date = local.to_date
    notification_window_started?(notification_window(date), minute) ||
      notification_window_runs_over?(notification_window(date - 1), minute)
  end

  # When the window +now+ is in ends, so the client can ask again then; nil
  # when paused or the schedule is every day, all day. With back-to-back
  # all-day windows this is a midnight that changes nothing.
  def notification_schedule_closes_at(now = Time.current)
    return if notification_schedule_always? || notifications_paused_until_active(now)

    zone = notification_time_zone
    local = now.in_time_zone(zone)
    date = local.to_date
    minute = local.hour * 60 + local.min
    today = notification_window(date)
    if notification_window_started?(today, minute)
      start_minute, end_minute = today
      notification_schedule_time(zone, start_minute > end_minute ? date + 1 : date, end_minute)
    elsif (yesterday = notification_window(date - 1))
      notification_schedule_time(zone, date, yesterday.last)
    end
  end

  def notification_schedule_always?
    notification_schedule_days == SCHEDULE_EVERY_DAY &&
      (0..6).all? { |day| notification_window_on(day) == [ 0, MINUTES_PER_DAY ] }
  end

  # Custom hours from the settings form or an import: nil, or day/minute
  # hashes with string or symbol keys. Stored by day, as integers.
  def notification_schedule_hours=(value)
    hours = Array(value).presence&.map do |entry|
      entry = entry.is_a?(Hash) || entry.is_a?(ActionController::Parameters) ? entry.to_h.stringify_keys : {}
      entry.slice("day", "start_minute", "end_minute").transform_values { |v| Integer(v, exception: false) || v }
    end
    super(hours&.sort_by { |entry| entry["day"].is_a?(Integer) ? entry["day"] : 7 })
  end

  # Organizations that would be left without an owner but still have other
  # members. Deleting the account is refused while there are any.
  def organizations_blocking_deletion
    organization_memberships.where(role: "owner").includes(:organization).map(&:organization).select do |organization|
      organization.owners.where.not(id: id).none? && organization.users.where.not(id: id).exists?
    end
  end

  # Organizations this user owns and is the only member of. They go away with
  # the account.
  def organizations_deleted_with_account
    organization_memberships.where(role: "owner").includes(:organization).map(&:organization).select do |organization|
      organization.users.where.not(id: id).none?
    end
  end

  # "Delete account": the row stays so the messages, reactions, polls, pins and
  # files the person posted keep an author and conversations stay readable,
  # but everything that identifies them or lets them back in is removed.
  # DM channel memberships are kept so a DM still shows "Deleted user"
  # instead of an empty name; non-DM channel memberships go.
  def anonymize!
    blocking = organizations_blocking_deletion
    raise SoleOwnerError.new(blocking) if blocking.any?

    transaction do
      organizations_deleted_with_account.each(&:destroy!)
      sessions.destroy_all
      # The name and role before anonymization, so the audit log can still say
      # who it was
      organization_memberships.reload.each do |membership|
        AuditEvent.record!(organization: membership.organization, actor: self, action: "member_left",
          target: self, metadata: { account_deleted: true, name: name, role: membership.role })
      end
      organization_memberships.destroy_all
      channel_memberships.joins(:channel).where.not(channels: { kind: Channel.kinds[:dm] }).destroy_all
      sent_invitations.pending.destroy_all
      mentions.destroy_all
      saved_messages.destroy_all
      message_reminders.destroy_all
      scheduled_messages.destroy_all
      drafts.delete_all
      notification_keywords.delete_all
      user_blocks.delete_all
      push_subscriptions.delete_all
      native_push_devices.delete_all
      user_notifications.delete_all
      # Their reactions stay, but not the bot feed's log of them
      reaction_events.delete_all
      # Their webhooks would go on posting under their name
      created_incoming_webhooks.destroy_all
      created_outgoing_webhooks.destroy_all
      photo.purge if photo.attached?

      random_password = SecureRandom.base58(48)
      update!(
        name: DELETED_NAME,
        display_name: nil,
        email: "deleted-#{id}@parletto.invalid",
        description: nil,
        password: random_password,
        password_confirmation: random_password,
        last_organization: nil,
        status_emoji: nil,
        status_text: nil,
        status_expires_at: nil,
        notifications_paused_until: nil,
        time_zone: nil,
        title: nil,
        pronouns: nil,
        otp_secret: nil,
        otp_enabled_at: nil,
        otp_last_used_at: nil,
        otp_recovery_code_digests: [],
        recent_emoji: [],
        skin_tone: nil,
        notification_sound: nil,
        message_display: nil,
        convert_emoticons: nil,
        quick_reactions: nil,
        deleted_at: Time.current
      )
    end
  end

  # Get unread counts for all channels this user is a member of
  # Excludes muted channels (muted channels don't show badges), and archived
  # or deleted ones, which the Unreads page leaves out. Their
  # unread_count stays, so unarchiving brings it back.
  def unread_counts_for_channels
    current_channel_memberships.merge(Channel.active).includes(:channel).each_with_object({}) do |membership, counts|
      # Only include non-muted channels in the counts
      unless membership.muted
        counts[membership.channel.id] = membership.unread_count
      end
    end
  end

  # Get unread counts grouped by organization
  # Excludes muted channels (muted channels don't contribute to organization
  # badges), and archived or deleted ones as above
  def unread_counts_for_organizations
    current_channel_memberships.merge(Channel.active)
      .includes(channel: :organization)
      .each_with_object({}) do |membership, org_counts|
        # Only include non-muted channels in the organization counts
        unless membership.muted
          org_id = membership.channel.organization_id
          org_counts[org_id] = (org_counts[org_id] || 0) + membership.unread_count
        end
      end
  end

  # The "unread_counts" cable message every badge update sends, from one
  # load of the memberships. As in Slack, a channel's number is
  # its unread messages that mention the user (mention_counts) and plain
  # unreads only make it bold; a DM's number stays its unread count. The org
  # rail's number is the organization's mentions plus its DM unreads
  # (organization_mention_counts), with a dot for any other unread.
  # counts and organization_counts are unread messages as before. Muted,
  # archived and deleted channels are left out as above.
  def unread_counts_payload
    User.unread_counts_payloads([ self ]).fetch(id)
  end

  # One channel membership as the unread payloads read it, without loading
  # a ChannelMembership and its Channel for each
  UnreadMembership = Struct.new(:id, :user_id, :channel_id, :organization_id, :kind, :unread_count, :last_read_at) do
    def dm? = kind == "dm"
  end

  # user id => unread_counts_payload for each of +users+, in a fixed number
  # of queries however many there are, so a message to a large channel
  # costs the same handful of queries for its members as for one person
  def self.unread_counts_payloads(users)
    user_ids = users.map(&:id)
    memberships = current_channel_memberships_of(user_ids).merge(Channel.active).merge(ChannelMembership.unmuted)
      .pluck(:id, :user_id, :channel_id, "channels.organization_id", "channels.kind", :unread_count, :last_read_at)
      .map { |row| UnreadMembership.new(*row) }
    channel_mentions = unread_mention_counts(memberships, user_ids)

    payloads = user_ids.index_with do
      { type: "unread_counts", counts: {}, organization_counts: {}, mention_counts: {}, organization_mention_counts: {} }
    end
    memberships.each do |membership|
      payload = payloads[membership.user_id]
      channel_id = membership.channel_id
      org_id = membership.organization_id
      payload[:counts][channel_id] = membership.unread_count
      payload[:organization_counts][org_id] = payload[:organization_counts].fetch(org_id, 0) + membership.unread_count
      mention_count = membership.dm? ? membership.unread_count : channel_mentions.fetch(membership.id, 0)
      payload[:mention_counts][channel_id] = mention_count unless membership.dm?
      payload[:organization_mention_counts][org_id] = payload[:organization_mention_counts].fetch(org_id, 0) + mention_count
    end
    payloads
  end

  # Channel memberships of +user_ids+ in organizations each still belongs to,
  # as current_channel_memberships for many users at once
  def self.current_channel_memberships_of(user_ids)
    in_organization = OrganizationMembership.where("organization_memberships.user_id = channel_memberships.user_id")
      .where("organization_memberships.organization_id = channels.organization_id")
    ChannelMembership.joins(:channel).where(user_ids_in(ChannelMembership, user_ids)).where(in_organization.arel.exists)
  end

  # "user_id IN (1, 2, 3)" on +model+'s table, with the ids as literals
  # rather than binds (an Arel node, not a hash condition). PostgreSQL
  # switches a prepared statement to a generic plan from its sixth run, and
  # without the ids that plan hash-joins every membership (PCORE-472).
  def self.user_ids_in(model, user_ids)
    model.arel_table[:user_id].in(user_ids.map { |id| Integer(id) })
  end

  # membership id => how many of the channel's unread messages mention the
  # membership's user, for the memberships among +memberships+ (those of
  # +user_ids+) with any unread. Derived from the mentions and the read
  # points, by the rule the badge counts them
  # (UnreadRetraction#on_channel_badge?): a message in the channel after its
  # read point, or a reply only in its thread that is also after the read
  # point of an unmuted participation. Never more than the channel's unread
  # count. At most two queries, none with nothing unread.
  def self.unread_mention_counts(memberships, user_ids)
    unread = memberships.select { |membership| membership.unread_count.positive? && !membership.dm? }
    return {} if unread.empty?

    by_pair = unread.index_by { |membership| [ membership.user_id, membership.channel_id ] }
    read_points = unread.map(&:last_read_at)
    # A mention is made once its message is saved, so the oldest read point
    # bounds both and the scan stays on the users' recent mentions
    oldest = read_points.all? ? read_points.min : nil
    # Each mention against its user's read point in that channel. Memberships
    # left out above (muted, archived, other organizations) are dropped below.
    rows = Mention.joins(:message).merge(Message.not_deleted)
      .joins("INNER JOIN channel_memberships ON channel_memberships.user_id = mentions.user_id " \
        "AND channel_memberships.channel_id = messages.channel_id")
      .where(user_ids_in(Mention, user_ids)).where("channel_memberships.unread_count > 0")
      .where("channel_memberships.last_read_at IS NULL OR messages.created_at > channel_memberships.last_read_at")
    rows = rows.where("mentions.created_at > ?", oldest).where("messages.created_at > ?", oldest) if oldest
    rows = rows.pluck("mentions.user_id", "messages.channel_id", "messages.created_at", "messages.thread_root_id", "messages.also_in_channel")
      .filter_map do |user_id, channel_id, created_at, root_id, also_in_channel|
        membership = by_pair[[ user_id, channel_id ]]
        [ membership, created_at, root_id, also_in_channel ] if membership
      end

    thread_only = rows.filter_map { |membership, _, root_id, also_in_channel| [ membership.user_id, root_id ] if root_id && !also_in_channel }
    participations = if thread_only.empty?
      {}
    else
      ThreadParticipation.where(user_id: thread_only.map(&:first).uniq, root_message_id: thread_only.map(&:last).uniq)
        .pluck(:user_id, :root_message_id, :muted, :last_read_at)
        .to_h { |user_id, root_id, muted, read_at| [ [ user_id, root_id ], [ muted, read_at ] ] }
    end

    counts = rows.each_with_object(Hash.new(0)) do |(membership, created_at, root_id, also_in_channel), result|
      if root_id && !also_in_channel
        muted, read_at = participations[[ membership.user_id, root_id ]]
        next if muted.nil? || muted || (read_at && created_at <= read_at)
      end
      result[membership.id] += 1
    end
    unread.to_h { |membership| [ membership.id, [ counts[membership.id], membership.unread_count ].min ] }
  end

  # Channel memberships in organizations the user still belongs to. Removal
  # from an organization keeps the channel memberships, so counts and other
  # per-channel data sent to the user must go through this.
  def current_channel_memberships
    channel_memberships.joins(:channel)
      .where(channels: { organization_id: organization_memberships.select(:organization_id) })
  end

  # Ensure user is a member of a channel
  def ensure_membership_in(channel)
    channel_memberships.find_or_create_by(channel: channel)
  end

  # Organization-related methods
  def owned_organizations
    organizations.joins(:organization_memberships).where(organization_memberships: { role: "owner" })
  end

  def member_organizations
    organizations.joins(:organization_memberships).where(organization_memberships: { role: "member" })
  end

  def organization_membership_for(organization)
    organization_memberships.find_by(organization: organization)
  end

  def owner_of?(organization)
    organization_membership_for(organization)&.owner?
  end

  def member_of?(organization)
    organization_memberships.exists?(organization: organization)
  end

  # A guest sees and joins only the channels they were added to,
  # can DM only people they share a channel with, and can't create channels
  def guest_of?(organization)
    organization_memberships.exists?(organization: organization, role: "guest")
  end

  # People in a channel or DM with this user in the organization, themselves
  # included: whom a guest may see and DM
  def channel_mates_in(organization)
    shared = ChannelMembership.joins(:channel)
      .where(channels: { organization_id: organization.id, deleted_at: nil })
      .where(channel_id: channel_memberships.select(:channel_id))
    organization.users.where(id: shared.select(:user_id)).or(organization.users.where(id: id))
  end

  private

  # Too short, on the common list, or the email or its local part
  def password_strong_enough
    candidate = password.downcase
    address = email.to_s.strip.downcase
    weak = password.length < PASSWORD_MIN_LENGTH ||
      COMMON_PASSWORDS.include?(candidate) ||
      (address.present? && [ address, address.split("@").first ].include?(candidate))
    errors.add(:password, PASSWORD_REQUIREMENT) if weak
  end

  # Nil, or at most QUICK_REACTIONS_MAX emoji, each a non-blank string as
  # short as a recent emoji
  def quick_reactions_is_a_list_of_emoji
    return if quick_reactions.nil?

    unless quick_reactions.is_a?(Array) && quick_reactions.all? { |e| e.is_a?(String) && e.strip.present? && e.length <= RECENT_EMOJI_LENGTH_MAX }
      return errors.add(:quick_reactions, "must be a list of emoji")
    end
    errors.add(:quick_reactions, "can have at most #{QUICK_REACTIONS_MAX} emoji") if quick_reactions.length > QUICK_REACTIONS_MAX
  end

  def broadcast_presence_visibility
    Presence.visibility_changed(self)
  end

  def broadcast_custom_status
    Presence.status_changed(self)
  end

  def notification_schedule_window_not_empty
    return unless notification_schedule_start_minute == notification_schedule_end_minute

    errors.add(:notification_schedule_end_minute, "must differ from the start")
  end

  def notification_time_zone
    (time_zone && ActiveSupport::TimeZone[time_zone]) || ActiveSupport::TimeZone["UTC"]
  end

  def notification_schedule_hours_valid
    hours = notification_schedule_hours
    return if hours.nil?

    days = hours.map { |entry| entry.is_a?(Hash) ? entry["day"] : nil }
    valid = hours.is_a?(Array) && days.uniq.size == days.size && hours.all? do |entry|
      entry.is_a?(Hash) && entry["day"].in?(0..6) && entry["start_minute"].in?(0...MINUTES_PER_DAY) &&
        entry["end_minute"].in?(1..MINUTES_PER_DAY) && entry["start_minute"] != entry["end_minute"]
    end
    errors.add(:notification_schedule_hours, "must give each day once, with a start from 0 to 1439 and a different end from 1 to 1440") unless valid
  end

  # Monday is bit 0
  def notification_schedule_day?(date)
    notification_schedule_days[(date.wday - 1) % 7] == 1
  end

  # [start_minute, end_minute] of the window that starts on +date+, nil on a
  # day off
  def notification_window(date)
    notification_window_on((date.wday - 1) % 7) if notification_schedule_day?(date)
  end

  # Day 0 is Monday. Its custom hours, or the start and end.
  def notification_window_on(day)
    custom = notification_schedule_hours&.find { |entry| entry["day"] == day }
    custom ? [ custom["start_minute"], custom["end_minute"] ] : [ notification_schedule_start_minute, notification_schedule_end_minute ]
  end

  # +minute+ falls in +window+ on the day it starts
  def notification_window_started?(window, minute)
    return false unless window

    start_minute, end_minute = window
    minute >= start_minute && (start_minute > end_minute || minute < end_minute)
  end

  # +minute+ falls in the overnight part of +window+, the day after it starts
  def notification_window_runs_over?(window, minute)
    return false unless window

    start_minute, end_minute = window
    start_minute > end_minute && minute < end_minute
  end

  # +minute+ after midnight on +date+ by the wall clock, in +zone+. A time
  # the DST switch skips comes out an hour later.
  def notification_schedule_time(zone, date, minute)
    date += minute / MINUTES_PER_DAY
    minute %= MINUTES_PER_DAY
    zone.local(date.year, date.month, date.day, minute / 60, minute % 60)
  end

  # The first window start after +time+, which is outside the schedule
  def next_notification_window_start(time)
    zone = notification_time_zone
    date = time.in_time_zone(zone).to_date
    (0..7).each do |offset|
      day = date + offset
      window = notification_window(day)
      next unless window

      start = notification_schedule_time(zone, day, window.first)
      return start if start > time
    end
    nil
  end

  # Other open tabs and devices stop or resume notifications at once
  def broadcast_notifications_paused
    NotificationsChannel.broadcast_to(self, {
      type: "notifications_paused",
      paused_until: notifications_paused_until_active&.iso8601,
      paused_by_schedule: notifications_paused_by_schedule?,
      schedule_closes_at: notification_schedule_closes_at&.iso8601
    })
  end
end
