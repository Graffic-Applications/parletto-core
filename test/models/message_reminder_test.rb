require "test_helper"

# PCORE-217: "Remind me about this" on a message
class MessageReminderTest < ActiveSupport::TestCase
  def setup
    @created_objects = []
    @user = create_user("reminder-model@example.com", "Reminder Model")
    @organization = create_organization("Reminder Model Org")
    @channel = create_channel("reminder-model-room")
    ChannelMembership.create!(user: @user, channel: @channel)
    @message = Message.create!(user: @user, channel: @channel, content: "<div>Ping me later</div>")
  end

  def remind(at)
    MessageReminder.create!(user: @user, message: @message, remind_at: at)
  end

  test "remind_at must be in the future and within a week" do
    assert MessageReminder.new(user: @user, message: @message, remind_at: 20.minutes.from_now).valid?
    assert_not MessageReminder.new(user: @user, message: @message, remind_at: 5.minutes.ago).valid?
    assert_not MessageReminder.new(user: @user, message: @message, remind_at: 8.days.from_now).valid?
    assert_not MessageReminder.new(user: @user, message: @message, remind_at: nil).valid?
  end

  test "allows a browser clock a little behind the server's" do
    assert MessageReminder.new(user: @user, message: @message, remind_at: 30.seconds.ago).valid?
  end

  test "due means pending and at or past remind_at" do
    soon = remind(20.minutes.from_now)
    later = remind(3.hours.from_now)

    travel 21.minutes do
      assert_equal [ soon ], MessageReminder.due.to_a
      soon.update!(delivered_at: Time.current)
      assert_empty MessageReminder.due
      assert_equal [ later ], MessageReminder.pending.to_a
    end
  end

  test "claim! succeeds once" do
    reminder = remind(20.minutes.from_now)
    other_copy = MessageReminder.find(reminder.id)

    assert reminder.claim!
    assert reminder.delivered_at.present?
    assert_not other_copy.claim!
  end

  test "deliverable while the user can read the message" do
    reminder = remind(20.minutes.from_now)
    assert reminder.deliverable?

    @message.update_column(:deleted_at, Time.current)
    assert_not reminder.reload.deliverable?
  end

  test "not deliverable once the user left the channel or the organization" do
    reminder = remind(20.minutes.from_now)

    ChannelMembership.where(user: @user, channel: @channel).destroy_all
    assert_not reminder.reload.deliverable?

    ChannelMembership.create!(user: @user, channel: @channel)
    OrganizationMembership.where(user: @user, organization: @organization).delete_all
    assert_not reminder.reload.deliverable?
  end

  test "destroying the message or the user removes its reminders" do
    remind(20.minutes.from_now)

    assert_difference -> { MessageReminder.count }, -1 do
      @message.destroy!
    end
  end
end
