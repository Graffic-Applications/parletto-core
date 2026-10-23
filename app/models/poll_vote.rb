class PollVote < ApplicationRecord
  belongs_to :poll
  belongs_to :poll_option
  belongs_to :user

  validates :user_id, uniqueness: { scope: :poll_id }
  validate :option_belongs_to_poll

  private

  def option_belongs_to_poll
    return if poll_option.nil? || poll_option.poll_id == poll_id

    errors.add(:poll_option, "must belong to this poll")
  end
end
