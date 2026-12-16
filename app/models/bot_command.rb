# A slash command a bot registered with PUT /api/v1/bot/commands: members
# see "/name [args] hint" after "/" in channels and DMs the bot is in, and
# running it records a CommandInvocation for the bot's event feed instead of
# posting a message. A name belongs to one bot per organization and can't be
# a built-in command's.
class BotCommand < ApplicationRecord
  NAME_FORMAT = /\A[a-z0-9-]{1,32}\z/
  MAX_PER_BOT = 25
  MAX_ARGS_LENGTH = 100
  MAX_HINT_LENGTH = 200
  # The composer's own commands (slashCommands.ts)
  BUILT_IN_NAMES = %w[shrug me topic status away active].freeze

  belongs_to :bot
  belongs_to :organization

  before_validation do
    self.organization_id ||= bot&.organization_id
    self.args = args.to_s.squish.presence
    self.hint = hint.to_s.squish.presence
  end

  validates :name, format: { with: NAME_FORMAT, message: "must be 1 to 32 lowercase letters, digits or dashes" }
  validates :args, length: { maximum: MAX_ARGS_LENGTH }
  validates :hint, length: { maximum: MAX_HINT_LENGTH }
  validate :name_is_free

  def as_client_json
    { name: name, args: args, hint: hint }
  end

  # The commands +user+ can run in +channel+: those of the active bots in
  # it, by name
  def self.for_channel(channel)
    bots = Bot.active.where(organization_id: channel.organization_id,
      user_id: channel.channel_memberships.select(:user_id))
    where(bot_id: bots.select(:id)).includes(:bot).order(:name)
  end

  private

  def name_is_free
    return if errors.include?(:name)

    if BUILT_IN_NAMES.include?(name)
      errors.add(:base, "/#{name} is a built-in command")
      return
    end
    owner = BotCommand.where(organization_id: organization_id, name: name).where.not(bot_id: bot_id).first&.bot
    errors.add(:base, "/#{name} is taken by #{owner.name}") if owner
  end
end
