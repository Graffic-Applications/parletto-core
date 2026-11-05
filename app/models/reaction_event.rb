# A reaction added to or removed from a bot's message (PCORE-338), listed in
# the bot's event feed (GET /api/v1/bot/events with reactions_after).
# Removing a reaction deletes its row, so the feed reads this log instead.
#
# Written with ReactionEvent.record from the reaction endpoints, not from
# model callbacks, so imports and retention don't log. Only messages posted
# by a bot are logged. Rows are never updated.
class ReactionEvent < ApplicationRecord
  ACTIONS = %w[added removed].freeze

  belongs_to :message
  belongs_to :user

  validates :emoji, presence: true
  validates :action, inclusion: { in: ACTIONS }

  def self.record(message:, user:, emoji:, action:)
    return unless message.user&.bot?

    create!(message: message, user: user, emoji: emoji, action: action)
  end
end
