class ChatRoomMembership < ApplicationRecord
  belongs_to :user
  belongs_to :chat_room

  validates :user_id, uniqueness: { scope: :chat_room_id }
  validates :unread_count, presence: true, numericality: { greater_than_or_equal_to: 0 }

  # Mark as read by updating the last_read_at timestamp and resetting counter
  def mark_as_read!
    update!(last_read_at: Time.current, unread_count: 0)
  end

  # Atomically increment the unread counter
  def increment_unread!
    increment!(:unread_count)
  end
end
