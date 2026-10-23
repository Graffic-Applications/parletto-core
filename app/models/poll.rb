class Poll < ApplicationRecord
  MIN_OPTIONS = 2
  MAX_OPTIONS = 10
  MAX_QUESTION_LENGTH = 300
  MAX_OPTION_LENGTH = 100
  # An optional duration closes the poll automatically (ClosePollsJob)
  MIN_DURATION = 5.minutes
  MAX_DURATION = 30.days

  class ClosedError < StandardError; end

  belongs_to :message
  has_many :options, -> { order(:position, :id) }, class_name: "PollOption", dependent: :destroy, inverse_of: :poll
  has_many :votes, class_name: "PollVote", dependent: :destroy

  validates :question, presence: true, length: { maximum: MAX_QUESTION_LENGTH }
  validate :option_count
  validate :duration_in_range, on: :create

  # Open polls whose duration has run out
  scope :due, -> { where(closed_at: nil).where(closes_at: ..Time.current) }

  # Duration in minutes as requested, kept to validate it
  attr_reader :duration_minutes

  # Builds a poll from a question and a list of option labels.
  # Blank labels are dropped; positions follow the given order.
  # A blank duration means the poll stays open.
  def self.build_from(question:, option_texts:, duration_minutes: nil)
    poll = new(question: question.to_s.strip)
    poll.duration_minutes = duration_minutes
    Array(option_texts).map { |text| text.to_s.strip }.reject(&:blank?).each_with_index do |text, index|
      poll.options.build(text: text, position: index)
    end
    poll
  end

  # Records the user's single choice, replacing any earlier vote.
  def vote!(user:, option:)
    raise ActiveRecord::RecordNotFound, "Option does not belong to this poll" unless option.poll_id == id
    raise ClosedError, "This poll is closed" if closed?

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

  def duration_minutes=(value)
    @duration_minutes = value.presence
    minutes = Integer(@duration_minutes, exception: false) if @duration_minutes
    self.closes_at = minutes && minutes > 0 ? Time.current + minutes.minutes : nil
  end

  # Closed once ClosePollsJob has run, or as soon as the duration is over
  def closed?
    closed_at.present? || (closes_at.present? && closes_at <= Time.current)
  end

  # Marks the poll closed. Returns true only for the call that closed it,
  # so the results are posted once.
  def close!
    with_lock do
      next false if closed_at.present?

      update!(closed_at: Time.current)
      true
    end
  end

  # The options with the most votes (several on a tie, none without votes)
  def winning_options
    counts = votes.group(:poll_option_id).count
    top = counts.values.max
    return [] if top.nil? || top.zero?

    options.select { |option| counts[option.id] == top }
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
      my_option_id: my_vote&.poll_option_id,
      closes_at: closes_at&.iso8601,
      closed: closed?
    }
  end

  private

  def option_count
    count = options.reject(&:marked_for_destruction?).size
    return if count.between?(MIN_OPTIONS, MAX_OPTIONS)

    errors.add(:options, "must have between #{MIN_OPTIONS} and #{MAX_OPTIONS} choices")
  end

  def duration_in_range
    return if duration_minutes.nil?

    minutes = Integer(duration_minutes, exception: false)
    return if minutes && minutes.minutes.between?(MIN_DURATION, MAX_DURATION)

    errors.add(:duration, "must be between #{MIN_DURATION.inspect} and #{MAX_DURATION.inspect}")
  end
end
