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

  test "unsubscribing mid-typing broadcasts stopped_typing" do
    subscribe channel_id: @channel.id
    perform :typing

    assert_broadcast_on(TypingChannel.channel_stream(@channel),
      { type: "stopped_typing", user_id: @user.id, user_name: @user.name }) do
      unsubscribe
    end
  end

  test "unsubscribing without typing, or after a stop, broadcasts nothing" do
    stream = TypingChannel.channel_stream(@channel)
    subscribe channel_id: @channel.id

    assert_no_broadcasts(stream) { unsubscribe }

    subscribe channel_id: @channel.id
    perform :typing
    perform :stop

    assert_no_broadcasts(stream) { unsubscribe }
  end

  # ActionCable's test stub records streams but drops their handlers, so this
  # calls the handler a broadcast on the stream runs for this subscriber
  def deliver(payload)
    subscription.send(:relay, payload.as_json)
  end

  def ping_from_teammate
    { type: "typing", user_id: users(:two).id, user_name: users(:two).name }
  end

  test "an open subscription relays teammates' pings to a member" do
    subscribe channel_id: @channel.id

    deliver ping_from_teammate

    assert_equal [ ping_from_teammate.as_json ], transmissions
    assert_has_stream TypingChannel.channel_stream(@channel)
  end

  test "an open subscription stops relaying once the user is removed from the organization" do
    subscribe channel_id: @channel.id
    @user.organization_memberships.where(organization: @channel.organization).destroy_all

    deliver ping_from_teammate

    assert_empty transmissions
    assert_no_streams
  end

  test "an open subscription stops relaying once the user leaves the channel" do
    root = messages(:one)
    subscribe channel_id: @channel.id, thread_root_id: root.id
    @user.channel_memberships.where(channel: @channel).destroy_all

    deliver ping_from_teammate

    assert_empty transmissions
    assert_no_streams
  end

  test "an open subscription stops relaying once the channel is deleted" do
    subscribe channel_id: @channel.id
    @channel.update_column(:deleted_at, Time.current)

    deliver ping_from_teammate

    assert_empty transmissions
    assert_no_streams
  end

  test "a removed user's pings are not broadcast" do
    subscribe channel_id: @channel.id
    @user.organization_memberships.where(organization: @channel.organization).destroy_all

    assert_no_broadcasts(TypingChannel.channel_stream(@channel)) do
      perform :typing
      perform :stop
    end
    assert_no_streams
  end

  test "pings of someone who left the channel are not broadcast" do
    subscribe channel_id: @channel.id
    @user.channel_memberships.where(channel: @channel).destroy_all

    assert_no_broadcasts(TypingChannel.channel_stream(@channel)) do
      perform :typing
    end
  end
end
