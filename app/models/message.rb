class Message < ApplicationRecord
  belongs_to :user
  belongs_to :channel
  belongs_to :thread_root, class_name: "Message", optional: true, counter_cache: :replies_count

  has_rich_text :content
  has_many :mentions, dependent: :destroy
  has_many :mentioned_users, through: :mentions, source: :user
  has_many :replies, class_name: "Message", foreign_key: :thread_root_id, dependent: :destroy
  has_many :thread_participations, foreign_key: :root_message_id, dependent: :destroy
  has_many :reactions, dependent: :destroy

  validates :content, presence: true, length: { minimum: 1, maximum: 1000 }

  scope :recent, -> { order(created_at: :desc) }

  after_create_commit :update_channel_last_message_at

  def root?
    thread_root_id.nil?
  end

  def thread_root_or_self
    thread_root || self
  end

  def reactions_grouped_by_emoji
    grouped = reactions.includes(:user).group_by(&:emoji)
    grouped.map do |emoji, reaction_records|
      {
        emoji: emoji,
        count: reaction_records.count,
        users: reaction_records.map(&:user)
      }
    end
  end

  private

  def update_channel_last_message_at
    channel.update_column(:last_message_at, created_at)
  end
end
