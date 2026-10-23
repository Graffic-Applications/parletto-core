require "test_helper"

class PollTest < ActiveSupport::TestCase
  def setup
    @created_objects = []
    @user = create_user("poll-model-one@example.com", "Poll One")
    @user2 = create_user("poll-model-two@example.com", "Poll Two")
    @organization = create_organization("Poll Model Org")
    @channel = create_channel("poll-model")
  end

  def create_poll(question: "Lunch?", options: %w[Pizza Sushi], duration_minutes: nil)
    message = Message.new(user: @user, channel: @channel, content: "<div>📊 Poll: #{question}</div>")
    message.poll = Poll.build_from(question: question, option_texts: options, duration_minutes: duration_minutes)
    message.save!
    message.poll
  end

  test "build_from strips labels, drops blanks and keeps order" do
    poll = Poll.build_from(question: "  Where?  ", option_texts: [ " Park ", "", "  ", "Beach" ])

    assert_equal "Where?", poll.question
    assert_equal [ "Park", "Beach" ], poll.options.map(&:text)
    assert_equal [ 0, 1 ], poll.options.map(&:position)
  end

  test "requires a question" do
    poll = Poll.build_from(question: " ", option_texts: %w[A B])
    assert_not poll.valid?
    assert_includes poll.errors[:question], "can't be blank"
  end

  test "requires between 2 and 10 options" do
    assert_not Poll.build_from(question: "Q", option_texts: [ "Only" ]).valid?
    assert_not Poll.build_from(question: "Q", option_texts: (1..11).map(&:to_s)).valid?

    poll = Poll.build_from(question: "Q", option_texts: (1..10).map(&:to_s))
    poll.message = Message.new(user: @user, channel: @channel, content: "<div>Q</div>")
    assert poll.valid?
  end

  test "limits question and option length" do
    assert_not Poll.build_from(question: "x" * 301, option_texts: %w[A B]).valid?

    message = Message.new(user: @user, channel: @channel, content: "<div>Q</div>")
    message.poll = Poll.build_from(question: "Q", option_texts: [ "A", "y" * 101 ])
    assert_not message.valid?
  end

  test "saving the message saves the poll and its options" do
    poll = create_poll

    assert poll.persisted?
    assert_equal %w[Pizza Sushi], poll.reload.options.map(&:text)
  end

  test "an invalid poll stops the message from being saved" do
    message = Message.new(user: @user, channel: @channel, content: "<div>Q</div>")
    message.poll = Poll.build_from(question: "Q", option_texts: [ "Only" ])

    assert_not message.save
    assert message.errors.full_messages.any? { |m| m.include?("between 2 and 10") }
  end

  test "vote! records one vote per user and changing it replaces the old one" do
    poll = create_poll
    pizza, sushi = poll.options.to_a

    poll.vote!(user: @user2, option: pizza)
    poll.vote!(user: @user2, option: sushi)

    assert_equal 1, poll.votes.count
    assert_equal sushi.id, poll.votes.find_by(user: @user2).poll_option_id
  end

  test "vote! rejects an option from another poll" do
    poll = create_poll
    other = create_poll(question: "Other?", options: %w[X Y])

    assert_raises(ActiveRecord::RecordNotFound) do
      poll.vote!(user: @user2, option: other.options.first)
    end
  end

  test "a vote cannot point at another poll's option" do
    poll = create_poll
    other = create_poll(question: "Other?", options: %w[X Y])

    vote = PollVote.new(poll: poll, poll_option: other.options.first, user: @user2)
    assert_not vote.valid?
  end

  test "as_json_for counts votes and includes only the viewer's own choice" do
    poll = create_poll
    pizza, sushi = poll.options.to_a
    poll.vote!(user: @user, option: pizza)
    poll.vote!(user: @user2, option: pizza)
    poll.reload

    json = poll.as_json_for(@user)
    assert_equal "Lunch?", json[:question]
    assert_equal 2, json[:total_votes]
    assert_equal({ pizza.id => 2, sushi.id => 0 }, json[:options].to_h { |o| [ o[:id], o[:votes_count] ] })
    assert_equal pizza.id, json[:my_option_id]

    outsider = create_user("poll-model-three@example.com", "Poll Three")
    assert_nil poll.as_json_for(outsider)[:my_option_id]
    assert_nil poll.as_json_for(nil)[:my_option_id]
  end

  test "destroying the message destroys the poll, options and votes" do
    poll = create_poll
    poll.vote!(user: @user2, option: poll.options.first)

    assert_difference({ "Poll.count" => -1, "PollOption.count" => -2, "PollVote.count" => -1 }) do
      poll.message.destroy
    end
  end

  test "a poll without a duration stays open" do
    poll = create_poll

    assert_nil poll.closes_at
    travel 1.year do
      assert_not poll.closed?
      assert_not_includes Poll.due, poll
    end
  end

  test "a duration sets closes_at and the poll is closed once it has passed" do
    freeze_time do
      poll = create_poll(duration_minutes: "60")

      assert_equal 1.hour.from_now, poll.closes_at
      assert_not poll.closed?
      assert_not_includes Poll.due, poll

      travel 1.hour
      assert poll.closed?
      assert_includes Poll.due, poll
    end
  end

  test "the duration must be between 5 minutes and 30 days" do
    [ "4", "0", "-5", "abc", (30.days.in_minutes.to_i + 1).to_s ].each do |minutes|
      poll = Poll.build_from(question: "Q", option_texts: %w[A B], duration_minutes: minutes)
      poll.message = Message.new(user: @user, channel: @channel, content: "<div>Q</div>")
      assert_not poll.valid?, "#{minutes} minutes should be refused"
      assert_includes poll.errors[:duration], "must be between 5 minutes and 30 days"
    end

    [ "5", 30.days.in_minutes.to_i, "", nil ].each do |minutes|
      poll = Poll.build_from(question: "Q", option_texts: %w[A B], duration_minutes: minutes)
      poll.message = Message.new(user: @user, channel: @channel, content: "<div>Q</div>")
      assert poll.valid?, "#{minutes.inspect} minutes should be accepted"
    end
  end

  test "close! sets closed_at once" do
    poll = create_poll(duration_minutes: 5)

    assert poll.close!
    assert poll.reload.closed_at.present?
    assert poll.closed?
    assert_no_changes -> { poll.reload.closed_at } do
      assert_not poll.close!
    end
    assert_not_includes Poll.due, poll
  end

  test "vote! is refused once the poll is closed" do
    poll = create_poll(duration_minutes: 5)

    travel 6.minutes do
      assert_raises(Poll::ClosedError) { poll.vote!(user: @user2, option: poll.options.first) }
    end

    poll.close!
    assert_raises(Poll::ClosedError) { poll.vote!(user: @user2, option: poll.options.first) }
    assert_equal 0, poll.votes.count
  end

  test "as_json_for includes when the poll closes and whether it is closed" do
    poll = create_poll(duration_minutes: 30)

    json = poll.as_json_for(@user)
    assert_equal poll.closes_at.iso8601, json[:closes_at]
    assert_equal false, json[:closed]

    poll.close!
    assert_equal true, poll.as_json_for(@user)[:closed]
  end

  test "winning_options gives the most voted options, all of them on a tie" do
    poll = create_poll(options: %w[Pizza Sushi Tacos])
    pizza, sushi, _tacos = poll.options.to_a
    assert_empty poll.winning_options

    poll.vote!(user: @user, option: pizza)
    assert_equal [ pizza ], poll.winning_options

    poll.vote!(user: @user2, option: sushi)
    assert_equal [ pizza, sushi ], poll.winning_options
  end
end
