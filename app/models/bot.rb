# A bot token (PCORE-254): scripts and bots send it as
# "Authorization: Bearer <token>" to read and post through /api/v1, for the
# few actions in Api::V1::BaseController::BOT_ACTIONS. Owners (shown as
# admins) create and revoke bots in Organization Settings → Integrations, and
# add them to channels there. Only a SHA-256 digest of the token is stored,
# with its first characters to tell tokens apart: the token itself is shown
# once, at creation.
#
# Each bot posts as its own user row (users.bot), named like the bot, so its
# messages, replies and reactions have an author like anyone's. That user is
# in no organization: it is not listed with the members, can't be mentioned or
# messaged, gets no email and can't log in. Revoking keeps both rows, so what
# the bot posted keeps its name, but the token stops working and the bot
# leaves its channels.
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

  # The token stops working and the bot leaves its channels. Its messages stay.
  def revoke!
    transaction do
      update!(revoked_at: Time.current)
      user.channel_memberships.destroy_all
    end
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

  def channels
    organization.channels.non_direct.active.where(id: user.channel_memberships.select(:channel_id))
  end
end
