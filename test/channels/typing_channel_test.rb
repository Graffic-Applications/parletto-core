require "test_helper"

class TypingChannelTest < ActionCable::Channel::TestCase
  setup do
    @user = users(:one)
    @channel = channels(:one)
    stub_connection current_user: @user
  end

  test "subscribes a member to the channel stream" do
    subscribe channel_id: @channel.id

    assert subscription.confirmed?
    assert_has_stream TypingChannel.channel_stream(@channel)
  end

  test "subscribes a member to a thread stream" do
    root = messages(:one)

    subscribe channel_id: @channel.id, thread_root_id: root.id

    assert subscription.confirmed?
    assert_has_stream TypingChannel.thread_stream(root)
  end

  test "rejects a user who is not a member of the channel" do
    subscribe channel_id: channels(:two).id

    assert subscription.rejected?
  end

  test "rejects an unknown channel" do
    subscribe channel_id: 0

    assert subscription.rejected?
  end

  test "rejects a deleted channel" do
    @channel.update_column(:deleted_at, Time.current)

    subscribe channel_id: @channel.id

    assert subscription.rejected?
  end

  test "rejects a channel member who was removed from the organization" do
    @user.organization_memberships.where(organization: @channel.organization).destroy_all

    subscribe channel_id: @channel.id

    assert subscription.rejected?
  end

  test "rejects a thread root from another channel" do
    subscribe channel_id: @channel.id, thread_root_id: messages(:two).id

    assert subscription.rejected?
  end

  test "rejects a thread root that is itself a reply" do
    reply = @channel.messages.create!(user: @user, content: "reply", thread_root: messages(:one))

    subscribe channel_id: @channel.id, thread_root_id: reply.id

    assert subscription.rejected?
  end

  test "typing broadcasts the sender to the channel stream" do
    subscribe channel_id: @channel.id

    assert_broadcast_on(TypingChannel.channel_stream(@channel),
      { type: "typing", user_id: @user.id, user_name: @user.name }) do
      perform :typing
    end
  end

  test "typing in a thread broadcasts to the thread stream only" do
    root = messages(:one)
    subscribe channel_id: @channel.id, thread_root_id: root.id

    assert_no_broadcasts(TypingChannel.channel_stream(@channel)) do
      assert_broadcasts(TypingChannel.thread_stream(root), 1) do
        perform :typing
      end
    end
  end

  test "pings faster than the minimum interval are dropped" do
    freeze_time
    subscribe channel_id: @channel.id
    stream = TypingChannel.channel_stream(@channel)

    assert_broadcasts(stream, 1) do
      perform :typing
      perform :typing
    end

    travel TypingChannel::MIN_PING_INTERVAL + 0.1.seconds do
      assert_broadcasts(stream, 1) { perform :typing }
    end
  end

  test "stop broadcasts stopped_typing" do
    subscribe channel_id: @channel.id

    assert_broadcast_on(TypingChannel.channel_stream(@channel),
      { type: "stopped_typing", user_id: @user.id, user_name: @user.name }) do
      perform :stop
    end
  end
end
