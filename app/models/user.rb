class User < ApplicationRecord
  include TwoFactorAuthentication

  has_secure_password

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
  has_many :saved_messages, dependent: :destroy
  has_many :message_reminders, dependent: :destroy
  has_many :scheduled_messages, dependent: :destroy
  has_many :user_group_memberships, dependent: :delete_all
  has_many :sidebar_sections, dependent: :destroy
  # Words that notify them like a mention
  has_many :notification_keywords, dependent: :delete_all
  # Browsers subscribed to Web Push
  has_many :push_subscriptions, dependent: :delete_all
  # The iOS and Android apps opted in to native push
  has_many :native_push_devices, dependent: :delete_all
  # Audit log entries this user made; kept when the account is anonymized
  has_many :audit_events, foreign_key: :actor_id, dependent: :delete_all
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

  after_update_commit :broadcast_notifications_paused, if: :saved_change_to_notifications_paused_until?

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

  # { emoji:, text:, expires_at: }, or nil when there is none or it expired
  def custom_status
    return if status_emoji.blank? && status_text.blank?
    return if status_expires_at&.past?

    { emoji: status_emoji, text: status_text, expires_at: status_expires_at&.iso8601 }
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

  # Pause notifications: no browser notifications until this time.
  # Like custom_status, nothing clears the column; a past time reads as nil.
  def notifications_paused_until_active
    notifications_paused_until if notifications_paused_until&.future?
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
      notification_keywords.delete_all
      push_subscriptions.delete_all
      native_push_devices.delete_all
      # Their reactions stay, but not the bot feed's log of them
      reaction_events.delete_all
      # Their webhooks would go on posting under their name
      created_incoming_webhooks.destroy_all
      created_outgoing_webhooks.destroy_all
      photo.purge if photo.attached?

      random_password = SecureRandom.base58(48)
      update!(
        name: DELETED_NAME,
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
    memberships = current_channel_memberships.merge(Channel.active).includes(:channel).reject(&:muted)
    channel_mentions = unread_mention_counts(memberships)

    payload = { type: "unread_counts", counts: {}, organization_counts: {}, mention_counts: {},
      organization_mention_counts: {} }
    memberships.each do |membership|
      channel = membership.channel
      org_id = channel.organization_id
      payload[:counts][channel.id] = membership.unread_count
      payload[:organization_counts][org_id] = payload[:organization_counts].fetch(org_id, 0) + membership.unread_count
      mention_count = channel.dm? ? membership.unread_count : channel_mentions.fetch(channel.id, 0)
      payload[:mention_counts][channel.id] = mention_count unless channel.dm?
      payload[:organization_mention_counts][org_id] = payload[:organization_mention_counts].fetch(org_id, 0) + mention_count
    end
    payload
  end

  # channel id => how many of the channel's unread messages mention the
  # user, for the channels among +memberships+ with any unread. Derived from
  # the mentions and the read points, by the rule the badge counts them
  # (UnreadRetraction#on_channel_badge?): a message in the channel after its
  # read point, or a reply only in its thread that is also after the read
  # point of an unmuted participation. Never more than the channel's unread
  # count. At most two queries, none with nothing unread.
  def unread_mention_counts(memberships)
    unread = memberships.select { |membership| membership.unread_count.positive? && !membership.channel.dm? }
    return {} if unread.empty?

    read_points = unread.to_h { |membership| [ membership.channel_id, membership.last_read_at ] }
    # A mention is made once its message is saved, so the oldest read point
    # bounds both and the scan stays on the user's recent mentions
    oldest = read_points.values.all? ? read_points.values.min : nil
    rows = mentions.joins(:message).merge(Message.not_deleted).where(messages: { channel_id: read_points.keys })
    rows = rows.where("mentions.created_at > ?", oldest).where("messages.created_at > ?", oldest) if oldest
    rows = rows.pluck("messages.channel_id", "messages.created_at", "messages.thread_root_id", "messages.also_in_channel")
      .select { |channel_id, created_at, _, _| read_points[channel_id].nil? || created_at > read_points[channel_id] }

    thread_only_root_ids = rows.filter_map { |_, _, root_id, also_in_channel| root_id if root_id && !also_in_channel }
    participations = if thread_only_root_ids.empty?
      {}
    else
      ThreadParticipation.where(user_id: id, root_message_id: thread_only_root_ids.uniq)
        .pluck(:root_message_id, :muted, :last_read_at).to_h { |root_id, muted, read_at| [ root_id, [ muted, read_at ] ] }
    end

    counts = rows.each_with_object(Hash.new(0)) do |(channel_id, created_at, root_id, also_in_channel), result|
      if root_id && !also_in_channel
        muted, read_at = participations[root_id]
        next if muted.nil? || muted || (read_at && created_at <= read_at)
      end
      result[channel_id] += 1
    end
    unread.to_h { |membership| [ membership.channel_id, [ counts[membership.channel_id], membership.unread_count ].min ] }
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

  def broadcast_presence_visibility
    Presence.visibility_changed(self)
  end

  def broadcast_custom_status
    Presence.status_changed(self)
  end

  # Other open tabs and devices stop or resume notifications at once
  def broadcast_notifications_paused
    NotificationsChannel.broadcast_to(self, {
      type: "notifications_paused",
      paused_until: notifications_paused_until_active&.iso8601
    })
  end
end
