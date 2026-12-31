# A message a user saved for later. Private to that user: no one
# else sees it, and the organization export leaves it out. Deleting the
# message removes it. A save can be checked off as completed (PCORE-817):
# completed_at is set, and it moves from In progress to Completed.
class SavedMessage < ApplicationRecord
  EXCERPT_LENGTH = 140

  belongs_to :user
  belongs_to :message

  validates :message_id, uniqueness: { scope: :user_id }

  scope :newest_first, -> { order(created_at: :desc, id: :desc) }
  scope :in_progress, -> { where(completed_at: nil) }
  scope :completed, -> { where.not(completed_at: nil) }

  def completed?
    completed_at.present?
  end

  # Completing twice keeps the first time; restoring clears it
  def mark_completed!(completed)
    if completed
      update!(completed_at: Time.current) unless completed?
    else
      update!(completed_at: nil) if completed?
    end
  end

  # The pin list's message fields, plus the channel summary (see
  # ChannelSummaries) so the list can say where the message is
  def as_client_json(channel:)
    {
      id: id,
      message_id: message_id,
      channel_id: message.channel_id,
      thread_root_id: message.thread_root_id,
      saved_at: created_at.iso8601,
      completed_at: completed_at&.iso8601,
      channel: channel,
      message: {
        id: message.id,
        excerpt: message.plain_text.to_s.squish.truncate(EXCERPT_LENGTH),
        created_at: message.created_at.iso8601,
        user: { id: message.user.id, name: message.user.shown_name }
      }
    }
  end
end
