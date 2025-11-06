class Reaction < ApplicationRecord
  belongs_to :message
  belongs_to :user

  validates :message, :user, :emoji, presence: true
  validates :emoji, length: { minimum: 1, maximum: 10 }
  validates :emoji, uniqueness: { scope: [ :message_id, :user_id ], message: "You've already reacted with this emoji" }

  scope :for_message, ->(message) { where(message: message) }
  scope :grouped_by_emoji, -> { group(:emoji).select(:emoji, "COUNT(*) as count") }
end
