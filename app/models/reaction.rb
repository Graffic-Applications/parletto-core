class Reaction < ApplicationRecord
  belongs_to :message
  belongs_to :user

  validates :message, :user, :emoji, presence: true
  # A Unicode emoji, or an organization's custom emoji as ":name:" (PCORE-239)
  validates :emoji, length: { minimum: 1, maximum: 10 }, unless: :custom_emoji?
  validates :emoji, uniqueness: { scope: [ :message_id, :user_id ], message: "You've already reacted with this emoji" }

  scope :for_message, ->(message) { where(message: message) }
  scope :grouped_by_emoji, -> { group(:emoji).select(:emoji, "COUNT(*) as count") }

  def custom_emoji?
    CustomEmoji.name_in_reaction(emoji).present?
  end
end
