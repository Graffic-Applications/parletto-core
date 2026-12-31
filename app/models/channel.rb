class Channel < ApplicationRecord
  belongs_to :organization
  belongs_to :created_by, class_name: "User", optional: true
  # A DM with yourself (notes to self): its one member
  belongs_to :self_dm_user, class_name: "User", optional: true
  has_many :messages, dependent: :destroy
  has_many :pins
  has_many :channel_bookmarks, dependent: :destroy
  # The documents under the Docs tab (ChannelDocument), oldest first
  has_many :documents, -> { ordered }, class_name: "ChannelDocument", dependent: :destroy
  # Its first document, the one the old canvas API reads and saves
  has_one :canvas, -> { ordered }, class_name: "ChannelDocument"
  has_many :channel_memberships, dependent: :destroy
  has_many :scheduled_messages, dependent: :destroy
  has_many :drafts, dependent: :delete_all
  has_many :users, through: :channel_memberships
  has_many :incoming_webhooks, dependent: :destroy
  has_many :outgoing_webhook_channels, dependent: :delete_all

  enum :kind, { public_channel: 0, private_channel: 1, dm: 2 }

  # The error for a message refused by postable_by?
  ONLY_OWNERS_CAN_POST_ERROR = "Only organization owners can post in this channel."
  # The error for a message refused by read_only?
  READ_ONLY_ERROR = "This conversation is read-only.".freeze
  # The error for a message refused because the channel is archived
  ARCHIVED_ERROR = "This channel is archived, so it takes no new messages.".freeze

  # Names are free text. Surrounding spaces are dropped and inner runs of
  # whitespace become one space, so "Release  planning" and "Release planning"
  # are the same name.
  normalizes :name, with: ->(name) { name.squish }
  # The topic is optional plain text shown on one line. It is squished like the
  # name (so line breaks become spaces), and an empty topic is stored as nil.
  normalizes :description, with: ->(description) { description.squish.presence }

  validates :name, presence: true, length: { minimum: 2, maximum: 100 }, unless: :dm?
  validates :description, length: { maximum: 250 }, allow_nil: true
  # One channel per name in an organization, ignoring case. Deleted channels
  # can't come back, so they free their name. Matches the partial unique index
  # on (organization_id, lower(name)).
  validates :name, uniqueness: { scope: :organization_id, case_sensitive: false,
                                 conditions: -> { where(deleted_at: nil) },
                                 message: "is already used by another channel in this organization" },
                   unless: -> { dm? || deleted? }
  validate :general_name_unchanged, on: :update, if: :name_changed?
  validates :only_owners_can_post, absence: { message: "can't be turned on in a direct message" }, if: :dm?
  # Only public channels can be default: new members join them without an invite
  validate :default_only_when_public, if: :default_for_new_members?

  # A deleted channel can't come back, so its incoming webhooks go with it
  after_update_commit -> { incoming_webhooks.destroy_all }, if: -> { saved_change_to_deleted_at? && deleted? }
  # Badges leave out archived and deleted channels
  after_update_commit :broadcast_unread_counts, if: -> { saved_change_to_archived_at? || saved_change_to_deleted_at? }

  scope :for_organization, ->(organization) { where(organization: organization) }
  scope :accessible_by_user, ->(user) {
    joins(:organization)
      .joins("JOIN organization_memberships ON organization_memberships.organization_id = organizations.id")
      .where(organization_memberships: { user_id: user.id })
      .not_deleted
  }

  scope :direct_messages, -> { where(kind: kinds[:dm]) }
  scope :non_direct, -> { where.not(kind: kinds[:dm]) }
  scope :public_channels, -> { where(kind: kinds[:public_channel]) }
  scope :private_channels, -> { where(kind: kinds[:private_channel]) }

  # Archive and delete scopes
  scope :archived, -> { where.not(archived_at: nil) }
  scope :not_archived, -> { where(archived_at: nil) }
  scope :deleted, -> { where.not(deleted_at: nil) }
  scope :not_deleted, -> { where(deleted_at: nil) }
  scope :active, -> { not_archived.not_deleted }
  # The channels every new member of the organization joins, besides General
  scope :new_member_defaults, -> { public_channels.active.where(default_for_new_members: true) }

  # Find a DM channel with exactly the given member IDs
  # This ensures the channel has exactly these members and no others
  scope :with_exact_members, ->(member_ids) {
    member_ids = Array(member_ids).map(&:to_i).uniq.sort

    # Find channels where:
    # 1. All specified members are in the channel
    # 2. The channel has exactly the right number of total members (no extras)
    # We do this by joining channel_memberships twice:
    # - Once to filter for the members we want
    # - Once to count ALL memberships in the channel
    joins("INNER JOIN channel_memberships cm1 ON cm1.channel_id = channels.id")
      .joins("INNER JOIN channel_memberships cm2 ON cm2.channel_id = channels.id")
      .where("cm1.user_id IN (?)", member_ids)
      .group("channels.id")
      .having("COUNT(DISTINCT cm1.user_id) = ?", member_ids.size)
      .having("COUNT(DISTINCT cm2.user_id) = ?", member_ids.size)
  }

  # Find or create a direct message channel with given members
  # @param member_ids [Array<Integer>] Array of user IDs
  # @param organization [Organization] The organization to create the DM in
  # @return [Channel] The found or newly created DM channel
  def self.find_or_create_dm(member_ids, organization)
    member_ids = Array(member_ids).map(&:to_i).uniq.sort
    return find_or_create_self_dm(member_ids.first, organization) if member_ids.size == 1

    # Find existing DM with exactly these members. An archived one is the DM
    # of a revoked bot, left with only the person in it.
    existing = organization.channels
      .direct_messages
      .not_archived
      .with_exact_members(member_ids)
      .first

    return existing if existing

    # Create new DM channel
    channel = organization.channels.build(kind: :dm)
    return nil unless channel.save

    # Create memberships for all members
    member_ids.each do |user_id|
      ChannelMembership.create!(channel: channel, user_id: user_id)
    end

    channel
  end

  # The DM of +user_id+ with themselves, one per person per organization
  # (the unique index makes a concurrent second one find the first). Not
  # just any one-member DM: someone who leaves the organization leaves its
  # DMs, so the other person can be the only member of one.
  def self.find_or_create_self_dm(user_id, organization)
    channel = organization.channels.find_by(self_dm_user_id: user_id)
    return channel if channel

    transaction(requires_new: true) do
      channel = organization.channels.create!(kind: :dm, self_dm_user_id: user_id)
      ChannelMembership.create!(channel: channel, user_id: user_id)
    end
    channel
  rescue ActiveRecord::RecordNotUnique
    organization.channels.find_by(self_dm_user_id: user_id)
  end

  # Users who may receive live events about this channel and its messages.
  # Public channels go to the whole organization except guests who aren't in
  # them. Private channels and DMs go only to their members, so
  # their content never reaches anyone else. +as_public+ true is the public
  # channel's audience whatever its kind: who could see it before it was
  # made private (make_private!).
  # Returns a fresh relation (never a cached association), so it always reflects current memberships.
  def broadcast_recipients(as_public: nil)
    memberships = OrganizationMembership.where(organization_id: organization_id)
    members = User.where(id: memberships.select(:user_id))
    in_channel = members.where(id: channel_memberships.select(:user_id))
    return in_channel unless as_public || public_channel?

    members.where(id: memberships.where.not(role: "guest").select(:user_id)).or(in_channel)
  end

  # Sends +payload+ to every one of broadcast_recipients: in the request up
  # to MessageNotificationService.inline_recipient_limit of them, beyond it
  # from ChannelFanoutJob, in turn with the channel's message fan-outs
  # (PCORE-500)
  def broadcast_to_recipients(payload, as_public: nil)
    if as_public
      if broadcast_recipients(as_public: true).count > MessageNotificationService.inline_recipient_limit
        ChannelFanoutJob.perform_later(self, payload, as_public: true)
      else
        broadcast_to_recipients_now(payload, as_public: true)
      end
    elsif MessageNotificationService.fan_out_later?(self)
      ChannelFanoutJob.perform_later(self, payload)
    else
      broadcast_to_recipients_now(payload)
    end
  end

  def broadcast_to_recipients_now(payload, as_public: nil)
    broadcast_recipients(as_public: as_public).find_each { |user| NotificationBroadcaster.deliver(user: user, payload: payload) }
  end

  # Fresh unread_counts to the members it holds unread for, once archiving,
  # unarchiving or deleting takes it off their badges or puts it back.
  # Muted members' unread was never on them. A batch's payloads come from one
  # set of queries (User.unread_counts_payloads).
  def broadcast_unread_counts
    unread_user_ids = channel_memberships.unmuted.where("unread_count > 0").select(:user_id)
    broadcast_recipients.where(id: unread_user_ids).find_in_batches do |users|
      payloads = User.unread_counts_payloads(users)
      users.each { |user| NotificationBroadcaster.deliver(user: user, payload: payloads.fetch(user.id)) }
    end
  end

  # Whether +user+ can see the channel: a public one if they are a member of
  # the organization but not a guest, otherwise only as a member
  # of the channel
  def visible_to?(user)
    return false unless user
    # Only members who aren't guests: a bot's user is in no
    # organization, so it sees just the channels it was added to
    return true if public_channel? && user.organization_memberships.where(organization_id: organization_id).where.not(role: "guest").exists?

    channel_memberships.exists?(user: user)
  end

  # Check if this is the General channel
  def general?
    name == "General"
  end

  # Check if user can archive this channel
  # Only organization owners/admins or the channel's managers can archive
  # General channel and DMs cannot be archived (a revoked bot's DM is
  # archived by the system, for good)
  def can_be_archived_by?(user)
    return false unless user
    return false if general? # General channel cannot be archived
    return false if dm?

    user.owner_of?(organization) || managed_by?(user)
  end

  # Check if user can delete this channel
  # Same as archive: never the General channel or a DM (Close conversation
  # is a DM's way out)
  def can_be_deleted_by?(user)
    return false unless user
    return false if general? # General channel cannot be deleted
    return false if dm?

    user.owner_of?(organization) || created_by_id == user.id
  end

  # Check if user can add members to or rename this channel (the caller
  # must already be a member). DMs are never edited: a different set of
  # people is a new DM. Private channels need an organization owner or one
  # of the channel's managers; public channels are open to any member.
  # Guests edit none.
  def can_be_edited_by?(user)
    return false unless user
    return false if dm? || user.guest_of?(organization)
    return true if public_channel?

    user.owner_of?(organization) || managed_by?(user)
  end

  # Whether an @mention by +user+ adds someone who isn't in the channel:
  # the same rule as adding members, and never a bot, which
  # can't add members
  def members_addable_by?(user)
    return false if user.nil? || user.bot?

    can_be_edited_by?(user)
  end

  # Who may remove someone else from the channel ("Remove from channel"):
  # organization owners and the channel's managers, as for archiving. Not
  # in General, which everyone stays in, a DM or an archived channel, and
  # never by a guest or a bot.
  def members_removable_by?(user)
    return false if user.nil? || user.bot? || dm? || general? || archived?

    # One query for both the guest and the owner check
    membership = user.organization_membership_for(organization)
    return false if membership.nil? || membership.guest?

    membership.owner? || managed_by?(user)
  end

  # Who may turn the "Bo joined" and "Bo left" lines off or on (channel
  # details' "Show when people join or leave", PCORE-825): organization
  # owners and the channel's managers. General included, never in a DM or
  # an archived channel, by a guest or a bot.
  def join_leave_messages_editable_by?(user)
    return false if user.nil? || user.bot? || dm? || archived?

    membership = user.organization_membership_for(organization)
    return false if membership.nil? || membership.guest?

    membership.owner? || managed_by?(user)
  end

  # Slack's Channel Managers (PCORE-980): members with the creator's rights
  # in this channel, renaming, the topic, removing people, archiving,
  # posting permissions, join and leave lines and making it private. Its
  # creator is the first one. Never in a DM, and never a guest or a bot.
  def managed_by?(user)
    return false if user.nil? || dm?

    manager_user_ids.include?(user.id)
  end

  # The managers' user ids, read once per record: GET .../channels/:id asks
  # for several rights at once
  def manager_user_ids
    @manager_user_ids ||= channel_memberships.where(manager: true).pluck(:user_id).to_set
  end

  def reload(*)
    @manager_user_ids = nil
    super
  end

  # Who may make a member a manager or remove one ("Make channel manager",
  # "Remove as channel manager"): organization owners and the managers,
  # as in Slack. Not in a DM or an archived channel, never by a guest or a
  # bot.
  def managers_editable_by?(user)
    return false if user.nil? || user.bot? || dm? || archived?

    membership = user.organization_membership_for(organization)
    return false if membership.nil? || membership.guest?

    membership.owner? || managed_by?(user)
  end

  # Same as editing, except General keeps its name (see general_name_unchanged)
  def can_be_renamed_by?(user)
    can_be_edited_by?(user) && !general?
  end

  # Announcement channels: with only_owners_can_post, only
  # organization owners post to the channel timeline. Everyone else can still
  # react and reply in threads. Incoming webhooks post regardless.
  def postable_by?(user)
    return false unless user
    return true unless only_owners_can_post?

    user.owner_of?(organization)
  end

  # Organization owners and, as in Slack ("Adjust channel posting
  # permissions"), the channel's managers turn it on or off, never in a DM
  def posting_restriction_editable_by?(user)
    return false if user.nil? || dm?

    owner_or_manager?(user)
  end

  # "Change to a private channel" (PCORE-828): organization owners and, as
  # in Slack, the channel's managers, never a bot or a guest (who can't
  # make private channels)
  def privacy_editable_by?(user)
    return false if user.nil? || user.bot?

    owner_or_manager?(user)
  end

  # An organization owner, or one of the channel's managers who is neither
  # a guest nor a bot, in one query for the role
  def owner_or_manager?(user)
    membership = user.organization_membership_for(organization)
    return false if membership.nil?
    return true if membership.owner?

    !membership.guest? && !user.bot? && managed_by?(user)
  end

  # Why the channel can't be made private, or nil if it can: only an active
  # public channel that new members don't join on their own. It is one way,
  # as in Slack: a private channel never goes public again.
  def make_private_error
    if dm? then "A direct message can't be made private"
    elsif private_channel? then "This channel is already private"
    elsif general? then "The General channel can't be made private"
    elsif default_for_new_members? then "A default channel can't be made private"
    elsif archived? then "An archived channel can't be made private"
    end
  end

  # The fewest people a group DM needs to become a channel, as in Slack
  CONVERT_MIN_MEMBERS = 3

  # Why the conversation can't be converted to a private channel, or nil if
  # it can (PCORE-842): only an active group DM of people, three or more,
  # that isn't a note to self
  def convert_to_channel_error
    if !dm? then "Only a group message can be converted to a channel"
    elsif self_dm? then "A note to yourself can't be converted to a channel"
    elsif archived? then "An archived conversation can't be converted to a channel"
    elsif users.exists?(bot: true) then "A conversation with a bot can't be converted to a channel"
    elsif channel_memberships.count < CONVERT_MIN_MEMBERS then "Convert a group message with at least three people"
    end
  end

  # "Convert to a private channel" on a group DM (PCORE-842): the same
  # record, so its links, messages, threads, files, pins and reactions stay,
  # becomes a private channel named +name+ with +user+ as its creator. Every
  # member keeps their read point, unread count and notification level, and
  # a member who closed the DM (PCORE-827) sees the channel too. False,
  # with errors, when the name is refused.
  def convert_to_private_channel!(user:, name:, description: nil)
    transaction do
      assign_attributes(kind: :private_channel, name: name, created_by: user)
      self.description = description unless description.nil?
      raise ActiveRecord::Rollback unless save

      # Its creator is its first manager
      channel_memberships.where(user_id: user.id).update_all(manager: true)
      channel_memberships.where.not(closed_at: nil).update_all(closed_at: nil)
      true
    end || false
  end

  # A bot's DM once the bot is revoked: archived, so nobody posts
  # in it any more. Any other archived channel takes no new messages either,
  # but it can be unarchived. A DM with Parletto (system_dm?) is read-only
  # too: nothing reads what is written to it.
  def read_only?
    dm? && (archived? || system_dm?)
  end

  # A DM with yourself (notes to self)
  def self_dm?
    dm? && self_dm_user_id.present?
  end

  # The DM where Parletto (SystemSender) sends its welcome
  def system_dm?
    return false unless dm? && !self_dm?
    return users.any? { |user| SystemSender.user?(user) } if users.loaded?

    users.exists?(bot: true, email: SystemSender::EMAIL)
  end

  # The members of a DM other than +viewer+, which name it. A revoked bot has
  # left its DMs, so a read-only DM is named after the bots that
  # posted in it.
  def dm_others(viewer)
    return users if self_dm?

    others = users.where.not(id: viewer.id)
    return others unless read_only? && !others.exists?

    User.where(bot: true, id: messages.select(:user_id)).where.not(id: viewer.id)
  end

  # Check if channel is archived
  def archived?
    archived_at.present?
  end

  # Check if channel is deleted
  def deleted?
    deleted_at.present?
  end

  private

  def default_only_when_public
    errors.add(:base, "Only public channels can be default channels") unless public_channel?
  end

  # General is found by name (new members are auto-joined to it, and it can't
  # be archived or deleted), so a rename must not move that name on or off a channel
  def general_name_unchanged
    if name_was == "General"
      errors.add(:name, "of the General channel can't be changed")
    elsif general?
      errors.add(:name, "can't be General")
    end
  end
end
