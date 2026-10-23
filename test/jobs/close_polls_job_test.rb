require "test_helper"

# PCORE-81: a poll created with a duration is closed when it runs out. The
# results are posted to the channel, mentioning the poll's creator, and the
# channel gets the final counts.
class ClosePollsJobTest < ActiveSupport::TestCase
  include ActionCable::TestHelper

  def setup
    @created_objects = []
    @user = create_user("close-polls-owner@example.com", "Poll Closer")
    @member = create_user("close-polls-member@example.com", "Poll Voter")
    @other = create_user("close-polls-other@example.com", "Poll Other")
    @organization = create_organization("Close Polls Org")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @channel = create_channel("close-polls")
    ChannelMembership.create!(user: @user, channel: @channel)
    ChannelMembership.create!(user: @member, channel: @channel)
    ChannelMembership.create!(user: @other, channel: @channel)
  end

  def create_poll(options: %w[Pizza Sushi], duration_minutes: 5, question: "Lunch?")
    message = Message.new(user: @user, channel: @channel, content: "<div>📊 Poll: #{question}</div>")
    message.poll = Poll.build_from(question: question, option_texts: options, duration_minutes: duration_minutes)
    message.save!
    message.poll
  end

  def results_message
    @channel.messages.where.not(id: Poll.select(:message_id)).order(:id).last
  end

  test "closes a due poll and posts the results as its creator, mentioning them" do
    poll = create_poll
    pizza, sushi = poll.options.to_a
    poll.vote!(user: @user, option: pizza)
    poll.vote!(user: @member, option: pizza)
    poll.vote!(user: @other, option: sushi)

    travel 6.minutes do
      assert_difference "Message.count", 1 do
        ClosePollsJob.perform_now
      end
    end

    assert poll.reload.closed_at.present?
    message = results_message
    assert_equal @user, message.user
    assert_equal "📊 Poll closed: Lunch?\nAsked by @Poll Closer · Result: Pizza with 2 of 3 votes (67%).", message.plain_text
    assert_equal 1, message.content.body.fragment.find_all(Message::MENTION_ATTACHMENT_SELECTOR).size
  end

  test "reports a tie and a poll nobody voted on" do
    tie = create_poll(options: %w[Pizza Sushi Tacos], question: "Tie?")
    tie.vote!(user: @member, option: tie.options.first)
    tie.vote!(user: @other, option: tie.options.second)
    travel(6.minutes) { ClosePollsJob.perform_now(tie) }
    assert_includes results_message.plain_text, "Tie between Pizza and Sushi (1 vote each, 2 in total)."

    empty = create_poll(question: "Empty?")
    travel(6.minutes) { ClosePollsJob.perform_now(empty) }
    assert_includes results_message.plain_text, "No votes were cast."
  end

  test "escapes the question and options in the results" do
    poll = create_poll(question: "<b>Q</b>", options: [ "<i>A</i>", "B" ])
    poll.vote!(user: @member, option: poll.options.first)

    travel(6.minutes) { ClosePollsJob.perform_now(poll) }

    html = results_message.content.body.to_html
    assert_not_includes html, "<b>Q</b>"
    assert_not_includes html, "<i>A</i>"
    assert_includes results_message.plain_text, "Poll closed: <b>Q</b>"
  end

  test "broadcasts the final results to each channel member" do
    poll = create_poll
    poll.vote!(user: @member, option: poll.options.second)

    travel 6.minutes do
      ClosePollsJob.perform_now(poll)
    end

    payload = broadcasts(NotificationsChannel.broadcasting_for(@member))
      .map { |b| JSON.parse(b) }.find { |p| p["type"] == "poll_update" }
    assert_equal poll.message_id, payload["message_id"]
    assert_equal true, payload["poll"]["closed"]
    assert_equal poll.options.second.id, payload["poll"]["my_option_id"]
  end

  test "leaves polls that are still running or have no duration" do
    running = create_poll(duration_minutes: 60)
    open_ended = create_poll(duration_minutes: nil)

    travel 30.minutes do
      assert_no_difference "Message.count" do
        ClosePollsJob.perform_now
        ClosePollsJob.perform_now(running)
      end
    end

    assert_nil running.reload.closed_at
    assert_nil open_ended.reload.closed_at
  end

  test "closes each poll once" do
    poll = create_poll

    travel 6.minutes do
      ClosePollsJob.perform_now(poll)
      assert_no_difference "Message.count" do
        assert_no_broadcasts(NotificationsChannel.broadcasting_for(@member)) do
          ClosePollsJob.perform_now(poll)
          ClosePollsJob.perform_now
        end
      end
    end
  end

  test "closes a poll whose message was deleted without posting results" do
    poll = create_poll
    poll.message.update_columns(deleted_at: Time.current)

    travel 6.minutes do
      assert_no_difference "Message.count" do
        ClosePollsJob.perform_now
      end
    end
    assert poll.reload.closed_at.present?
  end

  test "still closes the poll when its creator left the channel" do
    poll = create_poll
    ChannelMembership.find_by(user: @user, channel: @channel).destroy!

    travel 6.minutes do
      assert_no_difference "Message.count" do
        ClosePollsJob.perform_now
      end
    end
    assert poll.reload.closed_at.present?
  end

  test "runs on a recurring schedule in production" do
    tasks = YAML.load_file(Rails.root.join("config/recurring.yml")).fetch("production")
    task = tasks.values.find { |t| t["class"] == "ClosePollsJob" }

    assert task, "ClosePollsJob is not scheduled"
    assert task["schedule"].present?
  end
end
