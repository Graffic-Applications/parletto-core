class ChannelMembership < ApplicationRecord
  belongs_to :user
  belongs_to :channel

  validates :user_id, uniqueness: { scope: :channel_id }
  validates :unread_count, presence: true, numericality: { greater_than_or_equal_to: 0 }

  def mark_as_read!
    update!(
      last_read_at: Time.current,
      unread_count: 0
    )
  end
end


