require "test_helper"

# A scheduled message posts once at its time, like a live send,
# unless it was cancelled, moved later, or its author lost access.
class SendScheduledMessagesJobTest < ActiveSupport::TestCase
  include ActionCable::TestHelper
  include ActiveJob::TestHelper

  def setup
    @created_objects = []
    @user = create_user("scheduled-job-me@example.com", "Scheduled Me")
    @reader = create_user("scheduled-job-reader@example.com", "Rhea Reader")
    @organization = create_organization("Scheduled Job Org")
    OrganizationMembership.create!(user: @reader, organization: @organization, role: "member")
    @channel = create_channel("scheduled-job-room")
    ChannelMembership.create!(user: @user, channel: @channel)
    ChannelMembership.create!(user: @reader, channel: @channel)
    @scheduled = ScheduledMessage.create!(user: @user, channel: @channel,
      content: "<div>Standup moved to 10</div>", send_at: 1.hour.from_now)
  end

  def reader_stream
    NotificationsChannel.broadcasting_for(@reader)
  end

  test "posts a due message once, with created_at at send time, like a live send" do
    travel 61.minutes do
      assert_difference -> { @channel.messages.count }, 1 do
        SendScheduledMessagesJob.perform_now(@scheduled)
        SendScheduledMessagesJob.perform_now
        SendScheduledMessagesJob.perform_now(@scheduled)
      end

      message = @channel.messages.last
      assert_equal @user, message.user
      assert_equal "Standup moved to 10", message.plain_text.to_s.strip
      assert_in_delta Time.current, message.created_at, 1.second
      assert_equal message, @scheduled.reload.message
      assert @scheduled.sent_at.present?
      assert_equal 1, ChannelMembership.find_by!(user: @reader, channel: @channel).unread_count
    end
  end

  test "broadcasts it and creates its mentions" do
    @scheduled.update!(content: %(<div>Hi <figure data-trix-attachment='{"content":"<span class=\\"mention\\">@Rhea Reader</span>","contentType":"text/x-mention"}'></figure></div>))

    travel 61.minutes do
      SendScheduledMessagesJob.perform_now(@scheduled)
    end

    message = @scheduled.reload.message
    assert_equal [ @reader ], message.mentions.map(&:user)
    payload = broadcasts(reader_stream).map { |b| JSON.parse(b) }.find { |b| b["type"] == "mention" }
    assert_equal message.id, payload.dig("message", "id")
    assert_equal "Scheduled Me", payload["sender_name"]
  end

  test "does nothing before it is due" do
    assert_no_difference -> { Message.count } do
      SendScheduledMessagesJob.perform_now(@scheduled)
    end
    assert @scheduled.reload.pending?
  end

  test "a cancelled one never posts" do
    @scheduled.cancel!

    travel 2.hours do
      assert_no_difference -> { Message.count } do
        SendScheduledMessagesJob.perform_now(@scheduled)
        SendScheduledMessagesJob.perform_now
      end
    end
  end

  test "moved later, the earlier run does nothing and it posts at the new time" do
    @scheduled.update!(send_at: 3.hours.from_now)

    travel 61.minutes do
      assert_no_difference -> { Message.count } do
        SendScheduledMessagesJob.perform_now(@scheduled)
      end
    end
    travel 181.minutes do
      assert_difference -> { Message.count }, 1 do
        SendScheduledMessagesJob.perform_now(@scheduled)
      end
    end
  end

  test "is cancelled unsent when the author can no longer post in the channel" do
    ChannelMembership.where(user: @user, channel: @channel).delete_all

    travel 61.minutes do
      assert_no_difference -> { Message.count } do
        SendScheduledMessagesJob.perform_now(@scheduled)
      end
    end
    assert @scheduled.reload.cancelled_at.present?
    assert_nil @scheduled.sent_at
  end

  test "an archived channel cancels it" do
    @channel.update_column(:archived_at, Time.current)

    travel 61.minutes do
      assert_no_difference -> { Message.count } do
        SendScheduledMessagesJob.perform_now
      end
    end
    assert @scheduled.reload.cancelled_at.present?
  end

  # PCORE-804
  def schedule_reply(also_in_channel: false)
    @scheduled.cancel!
    @root = Message.create!(user: @reader, channel: @channel, content: "<div>Who has the keys?</div>")
    ScheduledMessage.create!(user: @user, channel: @channel, thread_root: @root,
      also_in_channel: also_in_channel, content: "<div>I do</div>", send_at: 1.hour.from_now)
  end

  test "a thread reply posts in its thread, as a reply sent then would" do
    scheduled = schedule_reply

    travel 61.minutes do
      assert_difference -> { @root.replies.count }, 1 do
        SendScheduledMessagesJob.perform_now(scheduled)
        SendScheduledMessagesJob.perform_now
      end
    end

    reply = scheduled.reload.message
    assert_equal [ @root, @user, false ], [ reply.thread_root, reply.user, reply.also_in_channel ]
    assert_equal 1, @root.reload.replies_count
    assert ThreadParticipation.exists?(user: @user, root_message: @root, muted: false), "the author follows the thread"
    assert_equal 1, ThreadParticipation.find_by!(user: @reader, root_message: @root).unread_count
    assert_equal 0, ChannelMembership.find_by!(user: @reader, channel: @channel).unread_count,
      "a reply only in its thread leaves the channel unread"
    payload = broadcasts(reader_stream).map { |b| JSON.parse(b) }.find { |b| b["type"] == "thread_reply" }
    assert_equal [ @root.id, reply.id ], [ payload["root_message_id"], payload["message_id"] ]
  end

  test "a thread reply also sent to the channel shows there too" do
    scheduled = schedule_reply(also_in_channel: true)

    travel 61.minutes do
      SendScheduledMessagesJob.perform_now(scheduled)
    end

    reply = scheduled.reload.message
    assert reply.also_in_channel
    assert_includes @channel.messages.in_channel_timeline, reply
    assert_equal 1, ChannelMembership.find_by!(user: @reader, channel: @channel).unread_count
    assert broadcasts(reader_stream).map { |b| JSON.parse(b) }.any? { |b| b["type"] == "channel_reply" }
  end

  test "a thread reply is cancelled unsent once its root is deleted" do
    scheduled = schedule_reply
    @root.update_column(:deleted_at, Time.current)

    travel 61.minutes do
      assert_no_difference -> { Message.count } do
        SendScheduledMessagesJob.perform_now
      end
    end
    assert scheduled.reload.cancelled_at.present?
    assert_nil scheduled.sent_at
  end

  test "destroying its root destroys a scheduled thread reply" do
    scheduled = schedule_reply

    @root.destroy!

    assert_not ScheduledMessage.exists?(scheduled.id)
  end
end
