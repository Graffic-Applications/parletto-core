class Poll < ApplicationRecord
  MIN_OPTIONS = 2
  MAX_OPTIONS = 10
  MAX_QUESTION_LENGTH = 300
  MAX_OPTION_LENGTH = 100

  belongs_to :message
  has_many :options, -> { order(:position, :id) }, class_name: "PollOption", dependent: :destroy, inverse_of: :poll
  has_many :votes, class_name: "PollVote", dependent: :destroy

  validates :question, presence: true, length: { maximum: MAX_QUESTION_LENGTH }
  validate :option_count

  # Builds a poll from a question and a list of option labels.
  # Blank labels are dropped; positions follow the given order.
  def self.build_from(question:, option_texts:)
    poll = new(question: question.to_s.strip)
    Array(option_texts).map { |text| text.to_s.strip }.reject(&:blank?).each_with_index do |text, index|
      poll.options.build(text: text, position: index)
    end
    poll
  end

  # Records the user's single choice, replacing any earlier vote.
  def vote!(user:, option:)
    raise ActiveRecord::RecordNotFound, "Option does not belong to this poll" unless option.poll_id == id

    attempts = 0
    begin
      vote = votes.find_or_initialize_by(user: user)
      vote.poll_option = option
      vote.save!
      vote
    rescue ActiveRecord::RecordNotUnique
      # A concurrent request created the vote first; update that one instead.
      attempts += 1
      retry if attempts < 2
      raise
    end
  end

  # Serialized poll state as seen by +viewer+ (whose own choice is included).
  def as_json_for(viewer)
    counts = votes.each_with_object(Hash.new(0)) { |vote, acc| acc[vote.poll_option_id] += 1 }
    my_vote = viewer && votes.find { |vote| vote.user_id == viewer.id }

    {
      id: id,
      message_id: message_id,
      question: question,
      options: options.map { |option| { id: option.id, text: option.text, votes_count: counts[option.id] } },
      total_votes: votes.size,
      my_option_id: my_vote&.poll_option_id
    }
  end

  private

  def option_count
    count = options.reject(&:marked_for_destruction?).size
    return if count.between?(MIN_OPTIONS, MAX_OPTIONS)

    errors.add(:options, "must have between #{MIN_OPTIONS} and #{MAX_OPTIONS} choices")
  end
end
