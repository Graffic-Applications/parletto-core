require "test_helper"

# PCORE-217: a reminder set on a message is sent to its user, and only them,
# once it is due, unless the message is gone or they can no longer read it.
class DeliverMessageRemindersJobTest < ActiveSupport::TestCase
  include ActionCable::TestHelper
  include ActiveJob::TestHelper

  def setup
    @created_objects = []
    @user = create_user("reminder-job-me@example.com", "Reminder Me")
    @author = create_user("reminder-job-author@example.com", "Reminder Author")
    @organization = create_organization("Reminder Job Org")
    OrganizationMembership.create!(user: @author, organization: @organization, role: "member")
    @channel = create_channel("reminder-job-room")
    ChannelMembership.create!(user: @user, channel: @channel)
    ChannelMembership.create!(user: @author, channel: @channel)
    @message = Message.create!(user: @author, channel: @channel, content: "<div>Ship the release notes</div>")
    @reminder = MessageReminder.create!(user: @user, message: @message, remind_at: 20.minutes.from_now)
  end

  def stream(user = @user)
    NotificationsChannel.broadcasting_for(user)
  end

  test "sends a due reminder to its user and marks it delivered" do
    travel 21.minutes do
      assert_broadcasts(stream, 1) do
        assert_no_broadcasts(stream(@author)) do
          DeliverMessageRemindersJob.perform_now(@reminder)
        end
      end
    end

    assert @reminder.reload.delivered_at.present?
    payload = JSON.parse(broadcasts(stream).last)
    assert_equal "message_reminder", payload["type"]
    reminder = payload["reminder"]
    assert_equal [ @reminder.id, @message.id, @channel.id, @organization.id ],
      reminder.values_at("id", "message_id", "channel_id", "organization_id")
    assert_equal "Reminder Author", reminder.dig("message", "user", "name")
    assert_equal "Ship the release notes", reminder.dig("message", "excerpt")
    assert_equal "reminder-job-room", reminder.dig("channel", "name")
  end

  test "does nothing before the reminder is due" do
    assert_no_broadcasts(stream) do
      DeliverMessageRemindersJob.perform_now(@reminder)
    end

    assert_nil @reminder.reload.delivered_at
  end

  test "sends each reminder once, whether scheduled or swept" do
    travel 21.minutes do
      assert_broadcasts(stream, 1) do
        DeliverMessageRemindersJob.perform_now(@reminder)
        DeliverMessageRemindersJob.perform_now
        DeliverMessageRemindersJob.perform_now(@reminder)
      end
    end
  end

  test "the sweep sends every due reminder" do
    later = MessageReminder.create!(user: @user, message: @message, remind_at: 3.hours.from_now)

    travel 21.minutes do
      assert_broadcasts(stream, 1) { DeliverMessageRemindersJob.perform_now }
    end
    assert_nil later.reload.delivered_at

    travel 4.hours do
      assert_broadcasts(stream, 1) { DeliverMessageRemindersJob.perform_now }
    end
    assert later.reload.delivered_at.present?
  end

  test "drops the reminder of a deleted message without sending it" do
    MessageDeletionService.delete(message: @message, user: @author, organization: @organization)

    travel 21.minutes do
      assert_no_broadcasts(stream) { DeliverMessageRemindersJob.perform_now(@reminder) }
    end
    assert_not MessageReminder.exists?(@reminder.id)
  end

  test "drops the reminder once the user left the channel" do
    ChannelMembership.where(user: @user, channel: @channel).destroy_all

    travel 21.minutes do
      assert_no_broadcasts(stream) { DeliverMessageRemindersJob.perform_now }
    end
    assert_not MessageReminder.exists?(@reminder.id)
  end

  test "drops the reminder once the channel was deleted" do
    @channel.update_column(:deleted_at, Time.current)

    travel 21.minutes do
      assert_no_broadcasts(stream) { DeliverMessageRemindersJob.perform_now }
    end
    assert_not MessageReminder.exists?(@reminder.id)
  end

  test "the scheduled run of a cancelled reminder does nothing" do
    DeliverMessageRemindersJob.set(wait_until: @reminder.remind_at).perform_later(@reminder)
    @reminder.destroy!

    travel 21.minutes do
      assert_no_broadcasts(stream) { perform_enqueued_jobs }
    end
  end
end
