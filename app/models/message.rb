class Message < ApplicationRecord
  belongs_to :user
  belongs_to :channel

  has_rich_text :content

  validates :content, presence: true, length: { minimum: 1, maximum: 1000 }

  scope :recent, -> { order(created_at: :desc) }
end
