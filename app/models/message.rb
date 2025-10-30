class Message < ApplicationRecord
  belongs_to :user
  belongs_to :channel

  has_rich_text :content
  has_many :mentions, dependent: :destroy
  has_many :mentioned_users, through: :mentions, source: :user

  validates :content, presence: true, length: { minimum: 1, maximum: 1000 }

  scope :recent, -> { order(created_at: :desc) }
end
