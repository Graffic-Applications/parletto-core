class PollOption < ApplicationRecord
  belongs_to :poll, inverse_of: :options
  has_many :votes, class_name: "PollVote", dependent: :destroy

  validates :text, presence: true, length: { maximum: Poll::MAX_OPTION_LENGTH }
end
