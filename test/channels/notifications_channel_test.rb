require "test_helper"

class NotificationsChannelTest < ActionCable::Channel::TestCase
  setup do
    @user = users(:one)
    @other = users(:two)
    @organization = organizations(:one)
    stub_connection current_user: @user
  end

  test "subscribes to the user's own stream and sends unread counts" do
    subscribe

    assert subscription.confirmed?
    assert_has_stream_for @user
    assert_equal "unread_counts", transmissions.last["type"]
  end

  test "unread counts leave out an organization the user was removed from" do
    channel = channels(:one)
    @user.channel_memberships.find_by!(channel: channel).update!(unread_count: 2)
    @user.organization_memberships.where(organization: channel.organization).destroy_all

    subscribe

    assert_not_includes transmissions.last["counts"].keys.map(&:to_i), channel.id
    assert_not_includes transmissions.last["organization_counts"].keys.map(&:to_i), channel.organization_id
  end

  test "mark_as_read resets an existing member's unread count" do
    membership = channel_memberships(:one)
    membership.update!(unread_count: 5, last_read_at: 1.day.ago)
    subscribe

    perform :mark_as_read, channel_id: membership.channel_id

    membership.reload
    assert_equal 0, membership.unread_count
    assert_in_delta Time.current, membership.last_read_at, 5.seconds
  end

  # PCORE-605: read on the desktop, the phone kept the badge and its Unreads
  # page said there was nothing unread. The counts go to the user's stream,
  # which every tab and device subscribes to, not just to this subscription.
  test "mark_as_read sends the new counts to all of the user's subscriptions" do
    membership = channel_memberships(:one)
    membership.update!(unread_count: 5, last_read_at: 1.day.ago)
    subscribe

    broadcasts = capture_broadcasts(NotificationsChannel.broadcasting_for(@user)) do
      perform :mark_as_read, channel_id: membership.channel_id
    end

    assert_equal %w[unread_counts notifications_read], broadcasts.map { |payload| payload["type"] }
    assert_equal 0, broadcasts.first["counts"][membership.channel_id.to_s]
    assert_equal 0, broadcasts.first["organization_counts"][membership.channel.organization_id.to_s]
  end

  # PCORE-617: the channel's notifications close on every device, however
  # it was opened, up to the newest message when it was read
  test "mark_as_read tells all of the user's subscriptions to close the channel's notifications" do
    membership = channel_memberships(:one)
    subscribe

    broadcasts = capture_broadcasts(NotificationsChannel.broadcasting_for(@user)) do
      perform :mark_as_read, channel_id: membership.channel_id
    end

    read = broadcasts.find { |payload| payload["type"] == "notifications_read" }
    assert_equal({ "type" => "notifications_read", "organization_id" => membership.channel.organization_id,
                   "channel_id" => membership.channel_id, "up_to_message_id" => Message.maximum(:id).to_i }, read)
  end

  test "mark_as_read does not join a private channel the user is not in" do
    channel = @organization.channels.create!(name: "secret", kind: :private_channel)
    @other.channel_memberships.create!(channel: channel, unread_count: 3)

    assert_no_membership_created_for(channel)
    assert_equal 3, channel.channel_memberships.find_by(user: @other).unread_count
  end

  test "mark_as_read does not join a DM the user is not in" do
    dm = @organization.channels.create!(kind: :dm)
    @other.channel_memberships.create!(channel: dm, unread_count: 2)

    assert_no_membership_created_for(dm)
    assert_equal 2, dm.channel_memberships.find_by(user: @other).unread_count
  end

  test "mark_as_read does not join a channel in another organization" do
    channel = channels(:two)
    channel_memberships(:two).update!(unread_count: 4)

    assert_no_membership_created_for(channel)
    assert_equal 4, channel_memberships(:two).reload.unread_count
  end

  test "mark_as_read does not auto-join a public channel in the user's organization" do
    channel = @organization.channels.create!(name: "open", kind: :public_channel)

    assert_no_membership_created_for(channel)
  end

  test "mark_as_read ignores an unknown channel" do
    subscribe

    assert_no_difference -> { ChannelMembership.count } do
      perform :mark_as_read, channel_id: 0
    end
    assert subscription.confirmed?
  end

  private

  def assert_no_membership_created_for(channel)
    subscribe

    assert_no_broadcasts(NotificationsChannel.broadcasting_for(@user)) do
      assert_no_difference -> { ChannelMembership.count } do
        perform :mark_as_read, channel_id: channel.id
      end
    end
    assert_not @user.channel_memberships.exists?(channel: channel)
  end
end
