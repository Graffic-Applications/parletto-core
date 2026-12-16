# A member ran a bot's slash command (BotCommand) in a channel or DM the bot
# is in. Nothing is posted: the bot reads it as a "command" event from GET
# /api/v1/bot/events with commands_after.
class CommandInvocation < ApplicationRecord
  MAX_TEXT_LENGTH = 4000

  belongs_to :bot
  belongs_to :user
  belongs_to :channel

  validates :name, presence: true
  validates :text, length: { maximum: MAX_TEXT_LENGTH }
end
