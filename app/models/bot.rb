# A bot token: scripts and bots send it as
# "Authorization: Bearer <token>" to read and post through /api/v1, for the
# few actions in Api::V1::BaseController::BOT_ACTIONS. Owners (shown as
# admins) create and revoke bots in Organization Settings → Integrations, and
# add them to channels there. Only a SHA-256 digest of the token is stored,
# with its first characters to tell tokens apart: the token itself is shown
# once, at creation.
#
# Each bot posts as its own user row (users.bot), named like the bot, so its
# messages, replies and reactions have an author like anyone's. That user is
# in no organization: it is not listed with the members, gets no email and
# can't log in. People who share a channel with it can mention it there and
# open a DM with it. Revoking keeps both rows, so what the bot
# posted keeps its name, but the token stops working and the bot leaves its
# channels and DMs.
class Bot < ApplicationRecord
  TOKEN_PREFIX = "pbot_".freeze
  TOKEN_BYTES = 32
  # Shown in the list: "pbot_" and the first 6 characters after it
  SHOWN_PREFIX_LENGTH = TOKEN_PREFIX.length + 6
  # The same limits as a user's name, since it is its user's name too
  MIN_NAME_LENGTH = 2
  MAX_NAME_LENGTH = 50

  belongs_to :organization
  belongs_to :user, dependent: :destroy
  belongs_to :created_by, class_name: "User"
  # Its slash commands, and the times members ran them
  has_many :commands, class_name: "BotCommand", dependent: :delete_all
  has_many :command_invocations, dependent: :delete_all

  validates :name, presence: true, length: { in: MIN_NAME_LENGTH..MAX_NAME_LENGTH }
  validates :token_digest, presence: true, uniqueness: true
  validates :token_prefix, presence: true

  before_validation { self.name = name.to_s.squish }
  # A bad name makes its user invalid too; say so once
  after_validation { errors.delete(:user) if errors.include?(:name) }

  scope :active, -> { where(revoked_at: nil) }

  # The plain token, set only on the instance that generated it
  attr_reader :token

  def self.digest(token)
    OpenSSL::Digest::SHA256.hexdigest(token.to_s)
  end

  # A new bot of +organization+, with its user and token, unsaved. Read the
  # token from #token once it is saved.
  def self.build_for(organization:, created_by:, name:)
    bot = new(organization: organization, created_by: created_by, name: name)
    password = SecureRandom.base58(48)
    bot.user = User.new(
      bot: true,
      name: bot.name.to_s.squish,
      email: "bot-#{SecureRandom.hex(12)}@bots.parletto.invalid",
      password: password,
      password_confirmation: password
    )
    bot.generate_token
    bot
  end

  # The unrevoked bot for +token+, or nil. The digest is looked up by index
  # and then compared in constant time.
  def self.find_by_token(token)
    return nil if token.blank?

    digest = digest(token)
    bot = active.find_by(token_digest: digest)
    bot if bot && ActiveSupport::SecurityUtils.secure_compare(bot.token_digest, digest)
  end

  def generate_token
    @token = "#{TOKEN_PREFIX}#{SecureRandom.urlsafe_base64(TOKEN_BYTES)}"
    self.token_digest = self.class.digest(@token)
    self.token_prefix = @token.first(SHOWN_PREFIX_LENGTH)
    @token
  end

  def revoked?
    revoked_at.present?
  end

  # Users of the organization's active bots that are in a channel with +user+
  # (not a DM, not archived or deleted): the bots +user+ may DM
  def self.users_sharing_channel_with(user, organization)
    shared = ChannelMembership.where(channel_id: organization.channels.non_direct.active.select(:id))
      .where(channel_id: user.channel_memberships.select(:channel_id))
    User.where(id: organization.bots.active.where(user_id: shared.select(:user_id)).select(:user_id))
  end

  # The token stops working and the bot leaves its channels, DMs and user
  # groups. Its DMs are archived, which makes them read-only for
  # the person. Its messages stay.
  def revoke!
    dms = transaction do
      now = Time.current
      update!(revoked_at: now)
      # Their names are free for other bots; leaving its channels refreshes
      # the members' "/" lists
      commands.delete_all
      dms = organization.channels.direct_messages.not_archived
        .where(id: user.channel_memberships.select(:channel_id)).to_a
      Channel.where(id: dms.map(&:id)).update_all(archived_at: now, updated_at: now)
      user.channel_memberships.destroy_all
      user.user_group_memberships.delete_all
      dms
    end
    # Archived, so the person's badges leave them out
    dms.each(&:broadcast_unread_counts)
  end

  # Throttled like Session#touch_last_seen!, so a busy bot isn't a write per request
  def touch_last_used!
    update_column(:last_used_at, Time.current) if last_used_at.nil? || last_used_at < 1.minute.ago
  end

  # Channels of the organization it can be added to: not DMs, not archived or
  # deleted
  def addable_channels
    organization.channels.non_direct.active
  end

  # Everyone in a channel or DM with the bot refetches its "/" list
  def broadcast_commands_changed
    organization.channels.not_deleted.where(id: user.channel_memberships.select(:channel_id)).find_each do |channel|
      channel.broadcast_to_recipients({
        type: "bot_commands_changed",
        channel_id: channel.id,
        organization_id: organization_id
      })
    end
  end

  def channels
    organization.channels.non_direct.active.where(id: user.channel_memberships.select(:channel_id))
  end
end
