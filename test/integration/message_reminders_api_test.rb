require "test_helper"

# PCORE-217: "Remind me about this". POST /api/v1/messages/:id/reminders sets
# one and schedules its delivery, GET /api/v1/message_reminders lists the
# pending ones in the current organization, and DELETE
# /api/v1/message_reminders/:id cancels one. Private to the user.
class MessageRemindersApiTest < ActionDispatch::IntegrationTest
  include ActiveJob::TestHelper

  def setup
    @created_objects = []
    @user = create_user("reminders-api-me@example.com", "Reminders Me")
    @other = create_user("reminders-api-other@example.com", "Reminders Other")
    @organization = create_organization("Reminders Api Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @channel = create_channel("reminders-api-room")
    ChannelMembership.create!(user: @user, channel: @channel)
    ChannelMembership.create!(user: @other, channel: @channel)
    log_in_as @user
  end

  def send_message(text, channel: @channel)
    Message.create!(user: @other, channel: channel, content: "<div>#{text}</div>")
  end

  def remind(message, at: 20.minutes.from_now)
    post "/api/v1/messages/#{message.id}/reminders", params: { remind_at: at&.iso8601 }, as: :json
  end

  def list
    get "/api/v1/message_reminders", as: :json
  end

  test "a member sets a reminder, and its delivery is scheduled for then" do
    message = send_message("Follow up on this")
    at = 1.hour.from_now.change(usec: 0)

    assert_enqueued_with(job: DeliverMessageRemindersJob, at: at) do
      remind(message, at: at)
    end

    assert_response :created
    reminder = MessageReminder.sole
    assert_equal [ @user, message, at ], [ reminder.user, reminder.message, reminder.remind_at ]
    body = response.parsed_body["reminder"]
    assert_equal message.id, body["message_id"]
    assert_equal at.iso8601, body["remind_at"]
    assert_equal "Follow up on this", body.dig("message", "excerpt")
    assert_equal "Reminders Other", body.dig("message", "user", "name")
  end

  test "a time in the past, too far ahead, or missing is refused" do
    message = send_message("When?")

    [ 1.hour.ago, 8.days.from_now, nil ].each do |at|
      remind(message, at: at)
      assert_response :unprocessable_entity
    end
    post "/api/v1/messages/#{message.id}/reminders", params: { remind_at: "soon" }, as: :json
    assert_response :unprocessable_entity
    assert_equal 0, MessageReminder.count
    assert_no_enqueued_jobs only: DeliverMessageRemindersJob
  end

  test "only messages in the user's channels can get a reminder" do
    private_channel = Channel.create!(name: "reminders-secret", organization: @organization, created_by: @other, kind: :private_channel)
    @created_objects << private_channel
    ChannelMembership.create!(user: @other, channel: private_channel)
    secret = send_message("Secret", channel: private_channel)

    remind(secret)

    assert_response :not_found
    assert_equal 0, MessageReminder.count
  end

  test "a deleted message can't get a reminder" do
    message = send_message("Gone")
    message.update_column(:deleted_at, Time.current)

    remind(message)

    assert_response :not_found
  end

  test "lists the user's pending reminders, soonest first" do
    first = send_message("First")
    second = send_message("Second")
    remind(second, at: 3.hours.from_now)
    remind(first, at: 20.minutes.from_now)
    MessageReminder.create!(user: @other, message: first, remind_at: 1.hour.from_now)
    delivered = MessageReminder.create!(user: @user, message: first, remind_at: 1.hour.from_now)
    delivered.update!(delivered_at: Time.current)

    list

    assert_response :success
    assert_equal %w[First Second], response.parsed_body["reminders"].map { |r| r.dig("message", "excerpt") }
    assert_equal [ @channel.id ], response.parsed_body["reminders"].map { |r| r.dig("channel", "id") }.uniq
  end

  test "the list leaves out deleted messages and channels the user left" do
    other_channel = create_channel("reminders-left")
    ChannelMembership.create!(user: @user, channel: other_channel)
    ChannelMembership.create!(user: @other, channel: other_channel)
    deleted = send_message("Deleted")
    left = send_message("Left", channel: other_channel)
    remind(deleted)
    remind(left)
    deleted.update_column(:deleted_at, Time.current)
    ChannelMembership.where(user: @user, channel: other_channel).destroy_all

    list

    assert_empty response.parsed_body["reminders"]
  end

  test "cancels a pending reminder of the user's own" do
    message = send_message("Never mind")
    remind(message)
    reminder = MessageReminder.sole

    delete "/api/v1/message_reminders/#{reminder.id}", as: :json

    assert_response :success
    assert_not MessageReminder.exists?(reminder.id)
  end

  test "another user's reminder can't be cancelled" do
    theirs = MessageReminder.create!(user: @other, message: send_message("Theirs"), remind_at: 1.hour.from_now)

    delete "/api/v1/message_reminders/#{theirs.id}", as: :json

    assert_response :not_found
    assert MessageReminder.exists?(theirs.id)
  end

  test "needs a login" do
    delete session_path
    list
    assert_response :unauthorized
  end
end
